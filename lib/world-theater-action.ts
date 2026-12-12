import { emoteFrame } from "./world-battle-crowd";
import type { AntPose, EmoteLoop } from "./world-crowd";
import { THEATER_ACTS, type TheaterLine, type TheaterPart } from "./world-theater-show";

export type TheaterMode = "play" | "preview" | "still";
export type ActorAction = { x: number; lift: number; stretch: number; roll: number; pose: AntPose; light: number; crouch: boolean };

function arc(t: number) {
  return t <= 0 || t >= 1 ? 0 : 4 * t * (1 - t);
}

/** Each line has an approach, a punch line, then a retreat. Depth always belongs to the recorded split. */
export function theaterAction(actor: { side: TheaterPart; x: number }, lead: number, line: TheaterLine | undefined,
  seconds: number, mode: TheaterMode, frames: Partial<Record<EmoteLoop, number>>): ActorAction {
  const sign = actor.side === "bullish" ? 1 : -1;
  const share = sign * lead, crouch = share <= -.3;
  const talking = line?.side === actor.side;
  const action: ActorAction = { x: actor.x, lift: 0, stretch: crouch ? .76 : 1, roll: crouch ? -sign * .13 : 0,
    pose: "idle", light: .49 + .24 * share + (talking ? .23 : 0), crouch };
  if (!line || mode === "still") return action;
  const playing = mode === "play";
  const t = playing ? seconds : seconds % 4.8;
  const approach = arc(t / 2.4), punch = arc((t - .35) / .56), echo = arc((t - 1.08) / .38);
  const step = (talking ? 1 : -.75) * approach * (playing ? .62 : .28);
  action.x -= sign * step;
  action.roll += sign * (talking ? .11 * Math.sin(t * 9) : -.18 * punch + .09 * echo) * approach;
  action.stretch *= 1 - .13 * arc((t - .13) / .22) + (talking ? 0 : -.12) * punch;
  if (playing && !crouch && !talking) action.lift = .15 * echo;
  if (talking) {
    const count = frames[line.gesture];
    if (count && t < 1.94) action.pose = `${line.gesture}-${emoteFrame(line.gesture, t, count)}`;
    action.light += .22 * punch;
    const jump = playing && !crouch;
    const beat = approach * Math.sin(t * 10);
    switch (line.gesture) {
      case "dance":
        action.x += .46 * beat;
        action.roll -= beat * .29;
        if (jump) action.lift = (.32 + (line.accent ? .18 : 0)) * arc(((t + .12) % .62) / .44) * approach;
        break;
      case "smug":
        action.roll += .11 * echo;
        if (jump) action.lift = .31 * punch + .15 * echo;
        break;
      case "howl":
        action.x += .065 * Math.sin(t * 39) * approach;
        if (jump) action.lift = (line.accent ? .48 : .36) * punch;
        break;
      case "kneel":
        action.stretch *= 1 - .24 * approach;
        action.roll += .13 * beat;
        break;
    }
  } else if (t > .6 && t < 1.95) {
    action.pose = line.id % 3 === 0 ? "phone" : "sigh";
  }
  // Both actors take a bow on the last response.
  if (playing && !line.highlight && line.id === THEATER_ACTS * 2 - 1) {
    const bow = arc((t - 1.62) / .87);
    action.roll += sign * .34 * bow;
    action.stretch *= 1 - .29 * bow;
  }
  return action;
}

/** A delayed ripple passes through both rows from the speaking actor's side. */
export function theaterReaction(x: number, z: number, line: TheaterLine, seconds: number) {
  const sign = line.side === "bullish" ? 1 : -1;
  const t = seconds - .62 - (4 - x * sign) * .075 - (z - 3.6) * .062;
  const wave = arc(t / .46);
  return { lift: wave * (line.accent ? .39 : .24), roll: -sign * .22 * wave, stretch: 1 - .13 * arc((t - .45) / .25) };
}
