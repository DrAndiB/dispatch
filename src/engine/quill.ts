// Marshal Quill: cautious, and believes every captured order.
// Like every commander, a pure function of belief. The marshal never sees the truth.
import { NORMAL, TICKS_PER_TURN, type Balance } from './config.ts';
import { faceValue } from './estimate.ts';
import { KEYS, distance, sections } from './map.ts';
import { plan, type Estimate } from './planner.ts';
import type { Belief, Command } from './types.ts';


export function quill(b: Belief, balance: Balance = NORMAL): Command {
  const q = balance.quill;
  const e = faceValue(b);
  // newer news from the same area replaces older; Quill trusts the officers but not yesterday's paper
  e.enemy = b.sightings
    .filter((s) => b.now - s.asOf <= q.memory)
    .filter((s) => !b.sightings.some((n) => n !== s && n.type === s.type && n.asOf > s.asOf && sections(n.place, s.place) <= 1))
    .map((s) => ({ place: s.place, type: s.type, men: s.men, weight: 1 }));
  for (const c of b.capturedOrders) {
    // whoever writes "march to the mill" will of course be at the mill
    if (b.now - c.arrivedAt > 24 || c.order.kind === 'withdraw') continue;
    e.enemy.push({ place: c.order.target, type: c.unitType, men: balance.men[c.unitType], weight: q.belief });
  }
  const day = b.now / (balance.turns * TICKS_PER_TURN);
  // bolder as the day runs out
  const margin = q.marginMorning + (q.marginEvening - q.marginMorning) * Math.min(1, day * 1.3);
  const command = plan(e, balance, { margin, inertia: q.inertia, conditions: true, forwardHq: false });
  guard(b, command, e, q.guards, q.guardTicks);
  return command;
}

/** The newest captured order names a key place: the marshal makes sure that it is well guarded. */
function guard(b: Belief, command: Command, e: Estimate, guards: number, guardTicks: number): void {
  const c = b.capturedOrders.filter((x) => b.now - x.arrivedAt <= guardTicks && x.order.kind !== 'withdraw')
    .sort((x, y) => y.arrivedAt - x.arrivedAt)[0];
  const key = c && KEYS.find((k) => k === c.order.target);
  if (!key) return;
  const nearest = e.own.filter((u) => !u.fighting).sort((x, y) => distance(x.place, key) - distance(y.place, key) || (x.id < y.id ? -1 : 1)).slice(0, guards);
  for (const u of nearest) {
    command.orders = command.orders.filter((o) => o.order.unit !== u.id);
    if (u.task?.target === key || command.orders.length >= e.riders) continue;
    command.orders.unshift({ order: { id: `red-${b.now}-guard-${u.id}`, unit: u.id, kind: b.keys[key]!.holder === 'red' ? 'hold' : 'attack', target: key }, route: 'safe' });
  }
}
