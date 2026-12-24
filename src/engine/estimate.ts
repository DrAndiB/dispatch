// Two ways of reading the same map. "Face value" believes every piece on it.
// "Sceptical" discounts by age and by officer, and reads the wording.
import type { Balance, UnitType } from './config.ts';
import { TICKS_PER_TURN } from './config.ts';
import { KEYS, MIRROR, direction, distance, findPath, roadLength, sections, type PlaceId } from './map.ts';
import { isOverdue, marchTicks, presumedOrder, ridersHome } from './belief.ts';
import type { EnemyEstimate, Estimate, OwnEstimate } from './planner.ts';
import type { Belief, Task, UnitBelief } from './types.ts';

const HOME = { blue: 'priory', red: 'manor' } as const;
/** An old report doesn't make a regiment weaker, it makes its place uncertain: it has probably gone towards a key place. */
function whereabouts(e: { place: PlaceId; type: UnitType; asOf: number }, b: Belief, balance: Balance): { place: PlaceId; weight: number }[] {
  const age = b.now - e.asOf;
  const stays = (KEYS.includes(e.place) ? 0.95 : 0.86) ** (age / TICKS_PER_TURN);
  const out = [{ place: e.place, weight: stays }];
  const looked = (p: PlaceId): boolean => (b.empties[p]?.asOf ?? -99) > e.asOf + 6 && b.now - b.empties[p]!.asOf <= 9;
  const goals = KEYS.map((k) => {
    const path = findPath(e.place, k);
    let left = age * balance.speed[e.type] * 0.7, i = 0;
    while (i < path.length - 1 && left >= roadLength(path[i]!, path[i + 1]!) * 50) left -= roadLength(path[i]!, path[++i]!) * 100;
    return { place: path[i]!, near: looked(path[i]!) ? 0 : 1 / (3 + distance(e.place, k)) };
  });
  const sum = goals.reduce((s, g) => s + g.near, 0);
  if (sum > 0) for (const g of goals) if (g.near > 0) out.push({ place: g.place, weight: ((1 - stays) * g.near) / sum });
  return out;
}

const MORALE = { steady: 85, shaken: 55, wavering: 33, fled: 0 };

function frame(b: Belief): Omit<Estimate, 'own' | 'enemy'> {
  return {
    side: b.side, now: b.now, hq: b.hq, hqMoving: b.hqMovingTo !== undefined, riders: ridersHome(b).length, dawn: b.now === 0,
    keys: Object.fromEntries(Object.entries(b.keys).map(([k, v]) => [k, v.holder])),
  };
}
const task = (t: Task): Task => ({ kind: t.kind, target: t.target });

export function faceValue(b: Belief): Estimate {
  const own: OwnEstimate[] = Object.values(b.units).filter((u) => u.state !== 'fled').map((u) => {
    const s = presumedOrder(b, u.id);
    return {
      id: u.id, type: u.type, men: u.men ?? u.menAtDawn, morale: MORALE[u.state], place: u.place, fighting: u.fighting,
      ...(s && s.answer !== 'ignoredWithdraw' && s.answer !== 'tooLate' ? { task: task(s.order), pending: s.confirmedAt === undefined } : {}),
    };
  });
  const enemy: EnemyEstimate[] = b.sightings.map((s) => ({ place: s.place, type: s.type, men: s.men, weight: 1 }));
  return { ...frame(b), own, enemy };
}

export function sceptical(b: Belief, balance: Balance): Estimate {
  const base = faceValue(b);
  const seen: { place: PlaceId; type: UnitType; men: number; asOf: number }[] = [];
  const biggest = (t: UnitType): number => balance.men[t] * (1 + balance.menSpread);
  const roster: UnitType[] = ['infantry', 'infantry', 'cavalry', 'cavalry', 'artillery'];
  for (const r of Object.values(b.enemyRouted)) roster.splice(roster.indexOf(r.type), 1);
  // newest first; the same regiment reported twice is one regiment
  for (const s of [...b.sightings].sort((x, y) => y.asOf - x.asOf)) {
    const i = roster.indexOf(s.type);
    const reach = Math.ceil((b.now - s.asOf + 6) / 9);
    if (i < 0 || seen.some((e) => e.type === s.type && e.asOf > s.asOf && sections(e.place, s.place) <= Math.min(reach, Math.ceil((e.asOf - s.asOf) / 9)))) continue;
    if (seen.some((e) => e.type === s.type && e.place === s.place)) continue;
    roster.splice(i, 1);
    const by = s.by === 'eye' || s.by === 'captured' ? null : b.units[s.by]!;
    seen.push({ place: s.place, type: s.type, men: Math.min(biggest(s.type), by?.officer === 'trautz' ? s.men / 2.05 : s.men), asOf: s.asOf });
  }
  // both armies have five regiments of known types: whatever nobody has seen is still somewhere
  for (const type of roster) seen.push({ place: MIRROR[HOME[b.side]]!, type, men: balance.men[type], asOf: 0 });
  const enemy: (EnemyEstimate & { asOf: number })[] = seen.flatMap((e) => whereabouts(e, b, balance).map((x) => ({ ...e, ...x })));
  // doubt: the share of the enemy that may no longer be where it was reported
  const total = seen.reduce((s, e) => s + e.men * balance.worth[e.type], 0) || 1;
  const firm = seen.reduce((s, e) => s + e.men * balance.worth[e.type] * (roster.includes(e.type) && e.asOf === 0 ? 0 : 0.8 ** ((b.now - e.asOf) / TICKS_PER_TURN)), 0);
  const doubt = 1 - firm / total;
  const gunsNow = new Set(b.guns.filter((g) => b.now - g.tick < TICKS_PER_TURN).map((g) => g.dir));
  const own = base.own.map((o): OwnEstimate => {
    const u: UnitBelief = b.units[o.id]!;
    const r: OwnEstimate = { ...o };
    const age = b.now - u.asOf;
    const s = presumedOrder(b, u.id);
    if (s && s.rider !== null && s.confirmedAt === undefined) {
      if (isOverdue(b, s.rider) && b.riders[s.rider]!.orderId === s.order.id && b.now > b.riders[s.rider]!.dueBack! + TICKS_PER_TURN) {
        // the rider should be back by now: the order may never have arrived
        const before = b.sent.filter((x) => x.order.unit === u.id && x !== s && x.confirmedAt !== undefined).at(-1);
        delete r.task;
        r.pending = false;
        if (before) r.task = task(before.order);
      } else r.pending = true;
    }
    // a unit under way since its last report has moved on
    if (s && !r.pending && r.task && r.task.target !== u.place && r.task.kind !== 'support') {
      const started = s.confirmedAt === undefined ? s.dueAt : Math.max(u.asOf, s.sentAt);
      if (b.now - started >= marchTicks(balance, u.type, u.place, r.task.target) && !u.fighting) r.place = r.task.target;
    }
    // Pell's lively mornings
    const trouble = u.officer === 'pell' && u.topic !== undefined && ['attacked', 'losing', 'withdrawing', 'fled'].includes(u.topic) && !u.byEye;
    if (trouble) {
      r.fighting = true;
      r.morale = u.topic === 'attacked' ? 65 : 35;
      r.men = u.men ?? u.menAtDawn * 0.75;
      if (!enemy.some((e) => e.place === u.place)) enemy.push({ place: u.place, type: 'infantry', men: 450, weight: Math.max(0.3, 0.9 ** (age / 6)), asOf: u.asOf });
    }
    // a letter without an address: Wren is somewhere else, on nobody's orders
    if (u.noAddress) delete r.task;
    if (!r.fighting && age > TICKS_PER_TURN && u.place !== b.hq && gunsNow.has(direction(b.hq, u.place))) {
      r.fighting = enemy.some((e) => sections(e.place, u.place) <= 1);
    }
    r.stale = age >= 5 * TICKS_PER_TURN || (trouble && age >= 2 * TICKS_PER_TURN);
    return r;
  });
  return { ...base, own, enemy, doubt };
}
