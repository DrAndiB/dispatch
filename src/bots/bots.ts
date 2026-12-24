// Computer players for the simulation. Trusting, sceptical and all-seeing use exactly the same
// planning; only the estimate they feed into it differs. That way the gap measures information.
import type { Battle } from '../engine/battle.ts';
import { truthForSimulation } from '../engine/battle.ts';
import { faceValue, sceptical } from '../engine/estimate.ts';
import { KEYS, PLACES, findPath, isWoods } from '../engine/map.ts';
import { plan, type Estimate, type Style } from '../engine/planner.ts';
import { Rng } from '../engine/rng.ts';
import { alive, goalOf, inFight, whereIs } from '../engine/truth.ts';
import type { Command, OrderKind } from '../engine/types.ts';

export const PLAYER_STYLE: Style = { margin: 1.1, inertia: 0.04, conditions: true, forwardHq: true };
export type Bot = (battle: Battle) => Command;

const nothing: Command = { orders: [] };

export const BOTS: Record<string, Bot> = {
  random(battle) {
    const b = battle.view;
    const rng = new Rng(`${battle.seed}/random/${battle.turn}`);
    const kinds: OrderKind[] = ['march', 'hold', 'attack', 'support', 'withdraw'];
    const orders = Object.keys(b.units).filter(() => rng.chance(0.4)).map((unit, i) => ({
      order: { id: `blue-${b.now}-${i}`, unit, kind: rng.pick(kinds), target: rng.pick(PLACES).id },
      route: rng.chance(0.5) ? ('fast' as const) : ('safe' as const),
    }));
    return { orders };
  },
  passive: (battle) => (battle.turn === 0 ? plan(faceValue(battle.view), battle.balance, { ...PLAYER_STYLE, forwardHq: false }) : nothing),
  trusting: (battle) => plan(faceValue(battle.view), battle.balance, PLAYER_STYLE),
  sceptical: (battle) => plan(sceptical(battle.view, battle.balance), battle.balance, PLAYER_STYLE),
  /** sceptical, and uses spare riders for false orders that send Quill to the wrong key place */
  deceiver(battle) {
    const b = battle.view;
    const command = plan(sceptical(b, battle.balance), battle.balance, PLAYER_STYLE);
    const spare = b.riders.filter((r) => !r.out).length - command.orders.length;
    if (battle.turn < 2 || spare < 2 || battle.turn > 13) return command;
    const goals = new Set(b.sent.filter((s) => !s.order.decoy).map((s) => s.order.target));
    const wrong = KEYS.find((k) => !goals.has(k)) ?? 'abbey';
    const reader = Object.values(b.units).filter((u) => u.state !== 'fled' && !command.orders.some((o) => o.order.unit === u.id))
      .find((u) => findPath(b.hq, u.place).some(isWoods));
    if (reader) command.orders.push({ order: { id: `blue-${b.now}-false`, unit: reader.id, kind: 'attack', target: wrong, decoy: true }, route: 'fast' });
    return command;
  },
  allseeing(battle) {
    return plan(trueEstimate(battle), battle.balance, PLAYER_STYLE); // the orders still travel by rider
  },
};

/** Everything as it really is, including where the enemy is going. */
export function trueEstimate(battle: Battle): Estimate {
    const t = truthForSimulation(battle);
    const e = faceValue(battle.view);
    e.enemy = alive(t, 'red').map((u) => ({ place: u.to === null && u.task.target === u.at ? u.at : goalOf(t, u), type: u.type, men: u.men, weight: 1 }));
    const pending = new Map(t.riders.filter((r) => r.side === 'blue' && r.load.order).map((r) => [r.unit!, r.load.order!]));
    e.own = alive(t, 'blue').map((u) => {
      const p = pending.get(u.id);
      return { id: u.id, type: u.type, men: u.men, morale: u.morale, place: whereIs(u), fighting: inFight(t, u), task: p ? { kind: p.kind, target: p.target } : { ...u.task }, pending: !!p };
    });
    e.keys = Object.fromEntries(Object.entries(t.keys).map(([k, v]) => [k, v.holder]));
    return e;
}
