import * as THREE from "three";
import { THEATER_STAGE } from "@/lib/world-theater-cast";
import type { ActorAction } from "@/lib/world-theater-action";
import type { TheaterLine } from "@/lib/world-theater-show";

/** Two follow spots and a single batch of pixel sparks. No dynamic shadow maps or screen-space passes. */
export function createTheaterLights() {
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const stamp = (paint: (ctx: CanvasRenderingContext2D) => void) => {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    paint(c.getContext("2d")!);
    const texture = new THREE.CanvasTexture(c);
    textures.push(texture);
    return texture;
  };
  const glow = stamp((ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "#fff"); g.addColorStop(.62, "#ffffffaa"); g.addColorStop(.85, "#ffffff44"); g.addColorStop(1, "#fff0");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  });
  const cone = stamp((ctx) => {
    const g = ctx.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, "#fff0"); g.addColorStop(.12, "#ffffffbb"); g.addColorStop(.5, "#fff");
    g.addColorStop(.88, "#ffffffbb"); g.addColorStop(1, "#fff0");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    ctx.globalCompositeOperation = "destination-in";
    const falloff = ctx.createLinearGradient(0, 0, 0, 64);
    falloff.addColorStop(0, "#fff"); falloff.addColorStop(.7, "#ffffff55"); falloff.addColorStop(1, "#fff0");
    ctx.fillStyle = falloff; ctx.fillRect(0, 0, 64, 64);
  });
  const star = stamp((ctx) => {
    ctx.fillStyle = "#fff";
    ctx.fillRect(24, 0, 16, 64); ctx.fillRect(0, 24, 64, 16); ctx.fillRect(16, 16, 32, 32);
  });
  const light = (map: THREE.Texture, color: number) => new THREE.MeshBasicMaterial({
    map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false
  });
  const spots = [0xff657b, 0xffce6e].map((color, i) => {
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(), light(cone, color));
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(), light(glow, color));
    const top = (i ? 1 : -1) * 3.48;
    const vertices = beam.geometry.getAttribute("position");
    vertices.setXYZ(0, top - .14, 4.74, -3.15);
    vertices.setXYZ(1, top + .14, 4.74, -3.15);
    beam.frustumCulled = false;
    pool.rotation.x = -Math.PI / 2;
    pool.scale.set(3.2, 1.1, 1);
    group.add(beam, pool);
    return { beam, pool, vertices };
  });
  const sparks = new THREE.InstancedMesh(new THREE.PlaneGeometry(), light(star, 0xffffff), 14);
  sparks.frustumCulled = false;
  const dummy = new THREE.Object3D();
  group.add(sparks);
  return {
    group,
    spot(index: number, actor: ActorAction, z: number, fade: number) {
      const { beam, pool, vertices } = spots[index];
      const x = actor.x, y = THEATER_STAGE.height;
      vertices.setXYZ(2, x - 1.57, y, z - .15);
      vertices.setXYZ(3, x + 1.57, y, z - .15);
      vertices.needsUpdate = true;
      pool.position.set(x, y + .012, Math.max(-2.99, Math.min(-1.01, z)));
      beam.material.opacity = actor.light * fade * .54;
      pool.material.opacity = actor.light * fade * .76;
    },
    burst(line: TheaterLine | undefined, actor: ActorAction, z: number, seconds: number) {
      const t = seconds - .36;
      sparks.visible = !!line && t >= 0 && t < 1.15;
      if (!sparks.visible || !line) return;
      const hope = line.side === "bullish";
      sparks.material.color.setHex(hope ? 0xffdd72 : 0xff8397);
      sparks.material.opacity = Math.min(1, (1.15 - t) * 2);
      sparks.count = line.accent ? 14 : 9;
      for (let i = 0; i < sparks.count; i++) {
        const a = i * 2.4, sign = i % 2 ? -1 : 1;
        const radius = .18 + t * (1.2 + .55 * Math.cos(a));
        const y = 2.23 + t * (2.5 + 1.04 * Math.sin(a)) - 3.5 * t * t;
        const size = y < THEATER_STAGE.height ? 0 : .15 + .08 * (1 + Math.cos(a + t * 12));
        dummy.position.set(actor.x + sign * radius, y, z + .1 * Math.cos(a));
        dummy.rotation.z = hope ? t * 3 + a : -sign * .45;
        dummy.scale.set(hope ? size : size * .44, size, 1); dummy.updateMatrix();
        sparks.setMatrixAt(i, dummy.matrix);
      }
      sparks.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      group.removeFromParent();
      for (const mesh of [sparks, ...spots.flatMap(({ beam, pool }) => [beam, pool])]) {
        mesh.geometry.dispose(); mesh.material.dispose();
      }
      sparks.dispose();
      textures.forEach((t) => t.dispose());
    }
  };
}
