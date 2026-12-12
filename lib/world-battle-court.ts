// Court markings, net, walkers and coin contacts use the same world coordinates.
export const COURT = { back: -1.07, front: 3.72, halfWidth: 6.22 } as const;
export const NET = {
  x: 0, z: (COURT.back + COURT.front) / 2, depth: COURT.front - COURT.back,
  postWidth: .25, height: 1.4
} as const;
export const PRESSURE_Z = COURT.front + .86;
export const STANDS = [{ z: -2.95, height: .82 }, { z: -1.93, height: .37 }] as const;
export const BENCH_SPACING = 1.04;
