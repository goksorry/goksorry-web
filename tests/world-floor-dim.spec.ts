import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { FLOOR_DIM, createFloorDim } from "../components/world/floor-dim";

/** Shade drawn straight down onto a floor point: the interpolated vertex alpha, or null where nothing is drawn. */
function shadeAt(mesh: THREE.Mesh, x: number, z: number): number | null {
  mesh.updateMatrixWorld(true);
  const hit = new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0];
  if (!hit?.face) return null;
  const p = mesh.geometry.getAttribute("position"), c = mesh.geometry.getAttribute("color");
  const [a, b, d] = [hit.face.a, hit.face.b, hit.face.c];
  const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
  const w = THREE.Triangle.getBarycoord(hit.point, corner(a), corner(b), corner(d), new THREE.Vector3())!;
  return c.getW(a) * w.x + c.getW(b) * w.y + c.getW(d) * w.z;
}

test("the floor shade starts at the walkable front edge and covers the rest of the floor", () => {
  const dim = createFloorDim();
  for (const front of [.8, 3.5, 7]) {
    dim.setFront(front);
    for (const x of [-34, 0, 34]) {
      expect(shadeAt(dim.mesh, x, front - .05)).toBeNull();
      expect(shadeAt(dim.mesh, x, front + .01)!).toBeLessThan(.05);
      expect(shadeAt(dim.mesh, x, front + FLOOR_DIM.fade / 2)!).toBeCloseTo(FLOOR_DIM.opacity / 2, 2);
      expect(shadeAt(dim.mesh, x, 12.4)!).toBeCloseTo(FLOOR_DIM.opacity, 2);
    }
  }
  dim.dispose();
});
