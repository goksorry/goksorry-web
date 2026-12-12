import type { Point } from "./world-navigation";
import type { WorldSide } from "./world";
import { NET } from "./world-battle-court";
import { CAMP_X } from "./world-presentation";

export type Team = Exclude<WorldSide, "neutral">;
export type FrontPhase = "advance" | "feint" | "press" | "regroup";
export type Player = Point & { side: WorldSide; spot: number };
type Contact = Point & { at: number; y: number; player?: Player; height: number };
export type Rally = { contacts: Contact[]; time: number; finish: number; duration: number; lead: number };
export type Ball = Point & { y: number; side: WorldSide; age: number; hit: Contact; smash: boolean; ground: boolean; time: number };
export const COIN_RADIUS = .46;
export const ballRest = { x: 0, y: 2.65, z: 1.86 };
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const arc = (t: number) => t <= 0 || t >= 1 ? 0 : 4 * t * (1 - t);
const smooth = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const opposite = (side: Team): Team => side === "bullish" ? "bearish" : "bullish";

// One shared clock for the exchange. A contact specifies both the end of the coin's flight and the
// player's jump apex. The court coordinates are stable while the camera turns or the frame rate changes.
export function startRally(players: Player[], bias: number, round: number): Rally {
  const team = (side: Team) => players.filter((a) => a.side === side);
  const squads = { bearish: team("bearish"), bullish: team("bullish") };
  const both = squads.bearish.length > 0 && squads.bullish.length > 0;
  const last: Team = !both ? squads.bearish.length ? "bearish" : "bullish"
    : bias === 0 ? round % 2 ? "bearish" : "bullish" : bias > 0 ? "bullish" : "bearish";
  // Alternate quick cross-court returns, high lobs and short rallies. No invented score or win counter.
  const beats = [[.86, 2.04, 3.08, 3.98, 4.8], [.79, 1.75, 2.49, 3.75], [.85, 1.7, 2.46, 3.21, 4.31, 5.13]][round % 3];
  const contacts: Contact[] = [{ ...ballRest, at: 0, height: 1.24 }];
  for (const [i, at] of beats.entries()) {
    const side = both && (beats.length - 1 - i) % 2 ? opposite(last) : last;
    const roster = squads[side], sign = CAMP_X[side];
    const lane = (round + (both ? Math.floor(i / 2) : i) + (sign > 0 ? 1 : 0)) % roster.length;
    const player = roster[lane], smash = i === beats.length - 1;
    const jump = smash ? 1.26 : .65 + .16 * ((round + i) % 3);
    // Each player stays in a lane. A lone team keeps the coin aloft on its own half.
    const x = sign * ([1.12, 2.39, 3.55][lane] + .14 * Math.sin(round + i * 4));
    const z = [1.64, 2.51, 1.41][lane] + .28 * Math.cos(i * 2 + round);
    const flight = beats[i + 1] - at;
    contacts.push({ at, player, x, z, y: 1.49 + COIN_RADIUS + jump, height: smash ? .92 : 1.48 * flight * flight });
  }
  const finish = beats[beats.length - 1] + .65;
  // A tie drops onto the centre tape. A larger difference sends the last return deeper.
  const lead = !both || !bias ? 0 : -Math.sign(bias) * (1.25 + Math.abs(bias) * 2.1);
  contacts.push({ x: lead, y: lead ? COIN_RADIUS : NET.height + COIN_RADIUS, z: lead ? 3.12 : 1.6, at: finish, height: 1.76 });
  contacts.push({ ...ballRest, at: finish + 1.08, height: 0 });
  return { contacts, time: 0, finish, duration: finish + 1.08, lead };
}

export function rallyPhase(r: Rally): FrontPhase {
  return r.time < 1.5 ? "advance" : r.time < r.finish - 1.48 ? "feint" : r.time < r.finish ? "press" : "regroup";
}

export function ballAt(r: Rally, time = r.time): Ball {
  let i = 0;
  while (i < r.contacts.length - 2 && time >= r.contacts[i + 1].at) i++;
  const hit = r.contacts[i], next = r.contacts[i + 1];
  const age = Math.max(0, time - hit.at), t = clamp(age / (next.at - hit.at));
  return {
    time, hit, age, side: hit.player?.side ?? "neutral", smash: next.at === r.finish, ground: hit.at === r.finish,
    x: mix(hit.x, next.x, t), z: mix(hit.z, next.z, t), y: mix(hit.y, next.y, t) + hit.height * arc(t)
  };
}

export function playerAt(r: Rally, player: Player, home: Point) {
  const sign = CAMP_X[player.side];
  let x = home.x, z = home.z, lift = 0, roll = 0, stretch = 1;
  // The three front players run in together, then split to cover the next return.
  const ready = smooth((r.time - player.spot * .066) / .68) * smooth((r.duration - r.time) / .84);
  x -= sign * ready * (.49 + .19 * Math.sin(r.time * 4.1 + player.spot));
  z += ready * .22 * Math.sin(r.time * 3.7 + player.spot * 2);
  for (const c of r.contacts) {
    if (c.player !== player) continue;
    const t = r.time - c.at, smash = c.at === r.contacts[r.contacts.length - 3].at;
    const airtime = smash ? .76 : .58;
    const approach = smooth((t + .75) / .62) * smooth((.67 - t) / .48);
    x = mix(x, c.x + sign * .1, approach);
    z = mix(z, c.z, approach);
    const jump = arc(t / airtime + .5);
    const load = arc((t + airtime / 2 + .19) / .24), land = arc((t - airtime / 2 + .04) / .22);
    lift += (c.y - 1.49 - COIN_RADIUS) * jump;
    roll += sign * (.15 * jump + .21 * arc((t + .07) / .3) - .19 * load);
    stretch += -.23 * load - .22 * land + .05 * jump;
  }
  return { x, z, lift, stretch, roll };
}

/** A wave over the stands, or the local viewer's chosen team. No change to samples, possession or other viewers. */
export function cheerWave(age: number, rank: number) {
  const t = age - rank * .077;
  return arc(t / .46) + .65 * arc((t - .54) / .38);
}
