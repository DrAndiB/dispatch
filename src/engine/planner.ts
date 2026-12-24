// The planning shared by the enemy commander and all computer players.
// It works on an Estimate, never on the truth. Players differ only in how they build the estimate.
import { TICKS_PER_TURN, matchup, type Balance, type UnitType } from './config.ts';
import { marchTicks } from './belief.ts';
import { KEYS, MIRROR, NEIGHBOURS, PLACE, distance, findPath, isWoods, sections, type PlaceId } from './map.ts';
import type { Command, Order, Route, Side, Task, UnitId } from './types.ts';

export interface OwnEstimate {
  id: UnitId;
  type: UnitType;
  men: number;
  morale: number;
  place: PlaceId;
  fighting: boolean;
  /** the task the unit is presumably following */
  task?: Task;
  /** the task was sent but should still be under way */
  pending?: boolean;
  /** worth sending a rider just to hear how things are */
  stale?: boolean;
}
export interface EnemyEstimate {
  place: PlaceId;
  type: UnitType;
  men: number;
  weight: number;
}
export interface Estimate {
  side: Side;
  now: number;
  hq: PlaceId;
  hqMoving: boolean;
  own: OwnEstimate[];
  enemy: EnemyEstimate[];
  keys: Record<PlaceId, Side | null>;
  riders: number;
  dawn: boolean;
  /** 0: sure of the picture, 1: guessing. Doubt makes the commander want a larger advantage. */
  doubt?: number;
}
export interface Style {
  /** how much stronger than the enemy the commander wants to be before trying something */
  margin: number;
  /** dislike of changing a unit's task */
  inertia: number;
  /** uses conditions in orders */
  conditions: boolean;
  /** brings headquarters forward to save time */
  forwardHq: boolean;
}

const mirrored = (side: Side, p: PlaceId): PlaceId => (side === 'blue' ? p : MIRROR[p]!);
const worth = (b: Balance, t: UnitType, men: number): number => men * b.worth[t];

export function plan(e: Estimate, b: Balance, style: Style): Command {
  const margin = style.margin * (1 + 0.6 * (e.doubt ?? 0));
  const ticksLeft = b.turns * TICKS_PER_TURN - e.now;
  const us = e.own;
  const near = [1, 0.75, 0.3];
  const foes: Record<PlaceId, { f: EnemyEstimate; w: number }[]> = {};
  const threat: Record<PlaceId, number> = {};
  for (const k of KEYS) {
    foes[k] = e.enemy.map((f) => ({ f, w: (near[sections(f.place, k)] ?? 0) * f.weight })).filter((x) => x.w > 0.02);
    threat[k] = foes[k].reduce((s, { f, w }) => s + w * worth(b, f.type, f.men), 0);
  }
  // fighting value of each unit at each key place, zero if it can't get there in time
  const value = us.map((u) => KEYS.map((k) => {
    const latency = e.dawn ? 0 : Math.min(ticksLeft, distance(e.hq, u.place));
    const eta = u.place === k ? 0 : marchTicks(b, u.type, u.place, k) + latency;
    if (eta >= ticksLeft) return 0;
    const list = foes[k]!;
    const total = list.reduce((s, { f, w }) => s + w * worth(b, f.type, f.men), 0);
    const versus = total > 0 ? list.reduce((s, { f, w }) => s + w * worth(b, f.type, f.men) * matchup(u.type, f.type, PLACE[k]!.terrain), 0) / total : 1;
    // a regiment that has just been beaten needs rest before it is sent anywhere
    const rested = !u.fighting && u.morale < 50 ? 0.4 : 1;
    return rested * worth(b, u.type, u.men) * (0.5 + u.morale / 200) * versus * (u.place === k ? b.combat.dugIn : 1);
  }));
  const chance = (force: number, i: number): number => {
    const k = KEYS[i]!;
    if (threat[k]! < 40) return force > 0 ? 0.92 : e.keys[k] === e.side ? 0.55 : 0.02;
    if (force === 0) return e.keys[k] === e.side ? 0.12 : 0.02;
    const r = force / (threat[k]! * margin);
    return (0.95 * r * r) / (0.6 + r * r);
  };
  const n = us.length, choices = KEYS.length + 1;
  const goalNow = us.map((u) => {
    const at = u.task ? u.task.target : u.place;
    return KEYS.indexOf(at);
  });
  let best = -Infinity, bestPick: number[] = [];
  const pick = new Array<number>(n).fill(0);
  for (let code = 0; code < choices ** n; code++) {
    let c = code, cost = 0;
    const force = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const g = (c % choices) - 1;
      c = Math.floor(c / choices);
      pick[i] = g;
      if (g >= 0) {
        force[g] = force[g]! + value[i]![g]!;
        cost += 0.004 * distance(us[i]!.place, KEYS[g]!);
        if (value[i]![g] === 0) cost += 0.05;
      }
      if (g !== goalNow[i]) cost += style.inertia;
      if (us[i]!.fighting && g !== goalNow[i]) cost += 0.05;
    }
    if (-cost + 1 <= best) continue; // can't win any more, the score is at most 1 - cost
    const p0 = chance(force[0]!, 0), p1 = chance(force[1]!, 1), p2 = chance(force[2]!, 2);
    const two = p0 * p1 * (1 - p2) + p0 * p2 * (1 - p1) + p1 * p2 * (1 - p0) + p0 * p1 * p2;
    const none = (1 - p0) * (1 - p1) * (1 - p2);
    const score = two - 0.25 * none - cost;
    if (score > best + 1e-9) {
      best = score;
      bestPick = [...pick];
    }
  }

  const command: Command = { orders: [] };
  const wanted: { unit: OwnEstimate; task: Task; condition?: Order['condition']; urgent: number }[] = [];
  const enemyAt = (p: PlaceId): number => e.enemy.filter((f) => f.place === p).reduce((s, f) => s + f.weight * worth(b, f.type, f.men), 0);
  /** enemy strength divided by own strength in the fight at a place, as far as known */
  const localOdds = (p: PlaceId): number => {
    const ours = us.filter((x) => x.place === p), theirs = e.enemy.filter((f) => f.place === p);
    const side = (own: { type: UnitType; men: number; k: number }[], foe: { type: UnitType; men: number; k: number }[]): number => {
      const total = foe.reduce((s, f) => s + f.k * worth(b, f.type, f.men), 0) || 1;
      return own.reduce((s, o) => s + o.k * worth(b, o.type, o.men) * foe.reduce((m, f) => m + (matchup(o.type, f.type, PLACE[p]!.terrain) * f.k * worth(b, f.type, f.men)) / total, 0), 0);
    };
    const o = ours.map((x) => ({ type: x.type, men: x.men, k: 0.5 + x.morale / 200 })), t = theirs.map((x) => ({ type: x.type, men: x.men, k: 0.85 * x.weight }));
    return t.length ? side(t, o) / Math.max(1, side(o, t)) : 0;
  };
  us.forEach((u, i) => {
    const g = bestPick[i]!;
    let task: Task;
    let condition: Order['condition'];
    let urgent = 1;
    if (g < 0) {
      const stay = u.task ? u.task.target : u.place;
      task = KEYS.includes(stay) ? { kind: 'hold', target: u.place } : (u.task ?? { kind: 'hold', target: u.place });
      const key = NEIGHBOURS[u.place]!.map((x) => x.to).find((p) => KEYS.includes(p));
      if (style.conditions && key && !isWoods(key)) condition = { when: { type: 'enemyAt', place: key }, then: { kind: 'support', target: key } };
      urgent = 0;
    } else {
      const k = KEYS[g]!;
      const company = bestPick.filter((x) => x === g).length > 1;
      if (u.place === k) task = { kind: 'hold', target: k };
      else if (u.type === 'artillery' && company) task = { kind: 'support', target: k };
      else if (enemyAt(k) > 0 || e.keys[k] !== e.side && k !== 'bridge') task = { kind: 'attack', target: k };
      else task = { kind: 'march', target: k };
      if (style.conditions && !condition) {
        const mine = us.reduce((s, _, j) => s + (bestPick[j] === g ? value[j]![g]! : 0), 0);
        const home = fallback(e, u.place === k ? k : u.place);
        if (threat[k]! > mine * 1.6 && home) condition = { when: { type: 'attacked' }, then: { kind: 'withdraw', target: home } };
        else if (task.kind === 'march') condition = { when: { type: 'enemyAt', place: k }, then: { kind: 'attack', target: k } };
      }
      urgent = task.kind === 'attack' ? 3 : task.kind === 'hold' ? 1 : 2;
    }
    // three routed regiments lose the battle: a unit that is losing its fight is called back in time
    if (u.fighting && u.morale < 70) {
      const home = fallback(e, u.place);
      if (home && localOdds(u.place) > (u.morale < 45 ? 1 : 1.25)) {
        task = { kind: 'withdraw', target: home };
        condition = undefined;
        urgent = 4;
      }
    }
    wanted.push({ unit: u, task, condition, urgent });
  });
  const same = (a: Task | undefined, t: Task, u: OwnEstimate): boolean => {
    if (!a) return t.kind === 'hold' && t.target === u.place;
    if (a.target !== t.target) return false;
    return a.kind === t.kind || (t.kind === 'hold' && a.kind !== 'withdraw') || (a.kind === 'attack' && t.kind === 'march') || (a.kind === 'support' && t.kind !== 'withdraw');
  };
  let riders = e.riders;
  let count = 0;
  const send = (u: OwnEstimate, task: Task, condition: Order['condition'], urgent: number): void => {
    const order: Order = { id: `${e.side}-${e.now}-${count++}`, unit: u.id, ...task, ...(condition ? { condition } : {}) };
    command.orders.push({ order, route: routeFor(e, u, urgent) });
    if (!e.dawn) riders--;
  };
  for (const w of wanted.sort((a, c) => c.urgent - a.urgent || (a.unit.id < c.unit.id ? -1 : 1))) {
    if (riders <= 0) break;
    if (same(w.unit.task, w.task, w.unit)) {
      if (e.dawn && w.condition) send(w.unit, w.task, w.condition, 0);
      continue;
    }
    send(w.unit, w.task, w.condition, w.urgent);
  }
  // spare riders fetch news from units not heard of for a long time
  for (const w of wanted) {
    if (riders <= 2 || !w.unit.stale || w.unit.pending) continue;
    if (command.orders.some((o) => o.order.unit === w.unit.id)) continue;
    send(w.unit, w.unit.task ?? w.task, w.condition, 0);
  }

  const close = (p: PlaceId): number => Math.min(9, ...e.enemy.filter((f) => f.weight > 0.3).map((f) => sections(f.place, p)));
  if (!e.hqMoving) {
    if (close(e.hq) <= 1) {
      const spots = [e.hq, ...['priory', 'tollhouse', 'orchard', 'brickworks'].map((p) => mirrored(e.side, p))];
      const to = spots.reduce((a, c) => (close(c) > close(a) ? c : a));
      if (to !== e.hq) command.moveHq = to;
    } else if (style.forwardHq) {
      const front = mirrored(e.side, 'tollhouse');
      if (e.hq !== front && close(front) >= 2) command.moveHq = front;
    }
  }
  return command;
}

function fallback(e: Estimate, from: PlaceId): PlaceId | undefined {
  const enemy = new Set(e.enemy.filter((f) => f.weight > 0.3).map((f) => f.place));
  const home = mirrored(e.side, 'priory');
  return NEIGHBOURS[from]!.map((n) => n.to).filter((p) => !enemy.has(p) && distance(p, home) < distance(from, home))
    .sort((p, q) => distance(p, home) - distance(q, home))[0];
}
/** The fast road through woods only when it is urgent or nobody seems to be about. */
function routeFor(e: Estimate, u: OwnEstimate, urgent: number): Route {
  const woods = findPath(e.hq, u.place).filter(isWoods);
  if (!woods.length) return 'fast';
  const risky = woods.some((w) => e.enemy.some((f) => f.weight > 0.3 && sections(f.place, w) <= 1));
  return risky || urgent < 3 ? 'safe' : 'fast';
}
