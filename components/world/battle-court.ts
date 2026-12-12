import * as THREE from "three";
import { BENCH_SPACING, COURT, NET, PRESSURE_Z, STANDS } from "@/lib/world-battle-court";
import { ballAt, ballRest, COIN_RADIUS, type Rally, type Team } from "@/lib/world-battle-rally";

const RED = 0xff574e, GOLD = 0xffbc36;
const colorOf = (team: string) => team === "bullish" ? GOLD : team === "bearish" ? RED : 0xffeeab;
type Box = (x: number, y: number, z: number, width: number, height: number, depth: number, material: THREE.Material) => THREE.Mesh;

/** Static court, grandstand and net share the room's geometry batching. */
export function buildCourt(box: Box, dark: THREE.Material, wood: THREE.Material, metal: THREE.Material,
  red: THREE.Material, gold: THREE.Material, tape: THREE.Material, lights: THREE.Material) {
  box(0, 2.57, -4.85, 13.45, 4.2, .12, dark);
  for (const sign of [-1, 1]) {
    const team = sign === 1 ? gold : red;
    // Team banners and two banks of lamps alongside the scoreboard.
    for (let i = 0; i < 4; i++) {
      box(sign * (6.1 + i * .35), 5.52 + i * .11, -4.53, .352, 5.65 - i * .22, .19, team);
      box(sign * (6.1 + i * .35), 2.86 + i * .22, -4.4, .351, .12, .08, tape);
    }
    for (let i = 0; i < 10; i++) {
      box(sign * (.3 + i * .57), 4.61, -4.53, .46, .084, .16, team);
      box(sign * (.3 + i * .57), 8.54, -4.54, .46, .084, .16, team);
    }
    box(sign * 7.82, 3.25, -3.63, .17, 6.47, .17, metal);
    for (const y of [3.85, 6.61]) {
      box(sign * 7.82, y, -3.55, 1.57, .94, .19, dark);
      for (let i = 0; i < 8; i++) box(sign * (7.27 + i % 4 * .36), y - .18 + Math.floor(i / 4) * .36, -3.42, .22, .22, .12, lights);
    }
    // The two painted halves and their inlaid boundary lines.
    const half = COURT.halfWidth + .31;
    box(sign * half / 2, .002, NET.z, half, .014, NET.depth + .42, team);
    for (let j = 0; j < 6; j++) box(sign * (.48 + j * 1.04), .016, NET.z, .028, .008, NET.depth, wood);
    for (const z of [COURT.back, COURT.front]) box(sign * COURT.halfWidth / 2, .028, z, COURT.halfWidth, .012, .063, tape);
    for (const x of [2.35, COURT.halfWidth]) box(sign * x, .026, NET.z, .055, .012, NET.depth, tape);
    for (const z of [NET.z - 1.02, NET.z, NET.z + 1.02]) {
      for (const d of [-1, 1]) box(sign * 5.65, .026, z + d * .145, .44, .012, .115, tape).rotation.y = -sign * d * .72;
    }
    for (let i = 0; i < 10; i++) box(sign * (.36 + i * .645), .01, COURT.front + .42, .54, .015, .14, team);
    // Pressure gauge along the near line.
    for (let i = 1; i <= 6; i++) box(sign * i * .25, .052, PRESSURE_Z, .18, .024, .12, tape);
  }
  for (const { height: y, z } of STANDS) {
    box(0, y / 2, z, 12.36, y, 1.02, wood);
    box(0, y - .09, z + .51, 12.4, .13, .055, metal);
    for (let i = 0; i < 10; i++) box((i - 4.5) * BENCH_SPACING, y, z, .92, .1, .65, dark);
  }
  // The top tape and both posts sit directly over the seam, including in a side view.
  const { x, z, depth, height, postWidth } = NET;
  box(x, .028, z, .064, .012, depth, tape);
  for (const end of [COURT.back, COURT.front]) {
    box(x, .73, end, .098, 1.46, .1, dark);
    box(x, 1.44, end, .17, .14, .17, lights);
    box(x, .23, end, postWidth, .46, postWidth, metal);
  }
  for (let i = 1; i < 18; i++) box(x, .95, COURT.back + i * depth / 18, .022, .8, .018, metal);
  for (let i = 0; i < 4; i++) box(x, .55 + i * .2, z, .022, .018, depth, metal);
  box(x, height - .045, z, .092, .09, depth, tape);
}

// A double-stamped pixel coin, drawn once. The trail follows earlier instants on the same parabola.
export function createCourtEffects() {
  const group = new THREE.Group();
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 48;
  const ctx = canvas.getContext("2d")!;
  for (const [r, color] of [[24, "#9d510e"], [22, "#fff6ac"], [20, "#ffbc29"], [17, "#b66514"], [15, "#ffe568"]] as const) {
    ctx.beginPath(); ctx.arc(24, 24, r, 0, 2 * Math.PI); ctx.fillStyle = color; ctx.fill();
  }
  ctx.fillStyle = "#a9570b";
  for (const [i, row] of ["100010001","100010001","111111111","010101010","111111111","010101010","001000100"].entries())
    for (let j = 0; j < row.length; j++) if (row[j] === "1") ctx.fillRect(11 + j * 3, 14 + i * 3, 3, 3);
  const stamp = new THREE.CanvasTexture(canvas);
  stamp.magFilter = THREE.NearestFilter; stamp.colorSpace = THREE.SRGBColorSpace;
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(COIN_RADIUS, COIN_RADIUS, .155, 24).rotateX(Math.PI / 2),
    [new THREE.MeshBasicMaterial({ color: 0xe48118 }), new THREE.MeshBasicMaterial({ map: stamp }), new THREE.MeshBasicMaterial({ map: stamp })]);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, color: 0x140e20, depthWrite: false }));
  const token = new THREE.Mesh(new THREE.OctahedronGeometry(.19), new THREE.MeshBasicMaterial());
  const pieces = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: .9, depthWrite: false }), 80);
  pieces.frustumCulled = false;
  // Update the illuminated play-by-play only on a new touch. No per-frame texture uploads.
  const display = document.createElement("canvas"); display.width = 864; display.height = 128;
  const pen = display.getContext("2d")!;
  const ticker = new THREE.CanvasTexture(display);
  ticker.colorSpace = THREE.SRGBColorSpace;
  const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 1.8), new THREE.MeshBasicMaterial({ map: ticker }));
  ribbon.position.set(0, 3.49, -4.73);
  let shown = "";
  function announce(text: string, side: string, hits: number) {
    const key = text + side + hits;
    if (shown === key) return;
    shown = key;
    pen.fillStyle = "#10181e"; pen.fillRect(0, 0, 864, 128);
    pen.fillStyle = "#1d2b34";
    for (let i = 0; i < 108; i++) for (let j = 0; j < 16; j++) pen.fillRect(i * 8, j * 8, 4, 4);
    const team = side === "bullish" ? "#ffcd58" : side === "bearish" ? "#ff8572" : "#fff3d2";
    for (let i = 0; i < 6; i++) {
      pen.fillStyle = i < hits ? team : "#445359";
      pen.fillRect(314 + i * 40, 101, 34, 7);
      for (const sign of [-1, 1]) {
        pen.fillStyle = sign < 0 ? "#f36e59" : "#f5b543";
        pen.globalAlpha = (side === "bullish" ? 1 : side === "bearish" ? -1 : 0) === sign ? 1 : .34;
        for (let j = -3; j <= 3; j++) pen.fillRect(428 + sign * (228 + i * 28 + Math.abs(j) * 8), 56 + j * 9, 13, 8);
        pen.globalAlpha = 1;
      }
    }
    pen.fillStyle = team; pen.font = "bold 51px sans-serif"; pen.textAlign = "center"; pen.fillText(text, 432, 76, 406);
    ticker.needsUpdate = true;
  }
  group.add(coin, shadow, token, pieces, ribbon);
  const obj = new THREE.Object3D(), tint = new THREE.Color();
  const spark = (x: number, y: number, z: number, w: number, h: number, angle: number, color: number) => {
    const i = pieces.count++;
    obj.position.set(x, y, z); obj.scale.set(w, h, 1); obj.rotation.z = angle; obj.updateMatrix();
    pieces.setMatrixAt(i, obj.matrix); pieces.setColorAt(i, tint.setHex(color));
  };
  return {
    group,
    draw(rally: Rally | null, line: { x: number } | null, cheer: { team: Team; age: number } | null) {
      pieces.count = 0;
      const ball = rally && ballAt(rally), p = ball ?? ballRest, t = ball?.time ?? 0;
      const hits = ball && rally ? rally.contacts.indexOf(ball.hit) : 0;
      const team = ball?.side === "bearish" ? "공포" : "희망";
      if (!line) announce("경기 대기", "neutral", 0);
      else if (!ball || !hits) announce("코인 배구", "neutral", 0);
      else if (ball.ground) announce(rally?.lead ? "랠리 종료!" : "다시 준비!", "neutral", hits - 1);
      else announce(team + (ball.smash ? " 스파이크!" : hits === 1 ? " 서브!" : hits % 2 ? " 반격!" : " 리시브!"), ball.side, hits);
      coin.visible = shadow.visible = token.visible = !!line;
      token.position.set(line?.x ?? 0, .26, PRESSURE_Z);
      token.material.color.setHex(colorOf(!line || Math.abs(line.x) < .03 ? "neutral" : line.x < 0 ? "bullish" : "bearish"));
      coin.position.set(p.x, p.y, p.z);
      coin.rotation.set(-.27, .93 * Math.sin(t * Math.PI * 3), Math.sin(t * Math.PI * 2) * .34);
      shadow.position.set(p.x, .07, p.z);
      shadow.scale.setScalar(.56 - p.y * .04);
      shadow.material.opacity = .56 - p.y * .08;
      if (rally && ball) {
        const { hit, age, side, smash, ground } = ball;
        const color = colorOf(side);
        for (let i = 1; i <= 12; i++) {
          const dt = i * .021;
          if (dt > age) break;
          const past = ballAt(rally, t - dt);
          const s = (1 - i / 13) * (smash ? .46 : .29);
          spark(past.x, past.y, past.z - .16, s, s, Math.PI / 4, i < 4 ? 0xfff3b4 : color);
        }
        if (age < .43 && hit.at > 0) {
          const u = age / .43;
          for (let i = 0; i < (ground || smash ? 20 : 11); i++) {
            const a = 2.4 * i + .4, d = .36 + (1 - (1 - u) ** 2) * (.48 + (i % 4) * .25);
            const x = hit.x + Math.cos(a) * d, y = hit.y + (ground ? Math.abs(Math.sin(a)) : Math.sin(a)) * d - u * u * .5;
            const size = (1 - u) * (smash || ground ? .19 : .13);
            spark(x, y, hit.z + .17, size * 2, size * .75, a, i % 3 ? color : 0xfff7d3);
          }
        }
      }
      if (cheer) {
        const sign = cheer.team === "bullish" ? 1 : -1;
        for (let i = 0; i < 36; i++) {
          const t = (cheer.age - i % 7 * .08) / 1.05;
          if (t < 0 || t > 1) continue;
          const x = sign * (1.2 + i * 1.343 % 3.24 + .52 * Math.sin(i + t * 5));
          const y = 1.55 + t * (7.3 + 2 * Math.cos(i)) - t * t * 10;
          if (y > .12) spark(x, y, 2.86, .074, .18, i + t * 9, i % 3 ? colorOf(cheer.team) : 0xfff3b4);
        }
      }
      pieces.visible = pieces.count > 0;
      pieces.instanceMatrix.needsUpdate = true;
      if (pieces.instanceColor) pieces.instanceColor.needsUpdate = true;
    },
    dispose() {
      group.removeFromParent();
      for (const mesh of [coin, pieces, shadow, token, ribbon]) {
        mesh.geometry.dispose();
        for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) mat.dispose();
      }
      pieces.dispose(); stamp.dispose(); ticker.dispose();
    }
  };
}
