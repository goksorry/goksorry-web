import * as THREE from "three";

/** The shade over the floor the visitor cannot walk to: it starts at the walkable front edge and deepens toward the camera. */
export const FLOOR_DIM = {
  /** World units from the edge to full shade. */
  fade: 1.4,
  opacity: .72,
  /** Reaches past every floor edge (x ±34.5, z 12.5) wherever the walkable front is. */
  width: 80, depth: 14
} as const;

export type FloorDim = {
  readonly mesh: THREE.Mesh;
  /** The walkable front edge (floor z) of the current frame. */
  setFront: (z: number) => void;
  dispose: () => void;
};

export function createFloorDim(): FloorDim {
  const { fade, opacity, width, depth } = FLOOR_DIM, x = width / 2;
  // Two strips across the floor: clear to full shade, then full shade. Alpha lives in the vertex colours.
  const rows: [z: number, alpha: number][] = [[0, 0], [fade, opacity], [depth, opacity]];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(rows.flatMap(([z]) => [-x, 0, z, x, 0, z]), 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(rows.flatMap(([, a]) => [1, 1, 1, a, 1, 1, 1, a]), 4));
  geometry.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5]);
  const material = new THREE.MeshBasicMaterial({ color: 0x05090c, vertexColors: true, transparent: true, depthWrite: false });
  // Over the floor, its litter and the contact shadows (y .025), under the click ring (y .03); ants and scenery still hide it.
  const mesh = new THREE.Mesh(geometry, material); mesh.position.y = .028;
  return {
    mesh,
    setFront(z) { mesh.position.z = z; },
    dispose() { geometry.dispose(); material.dispose(); }
  };
}
