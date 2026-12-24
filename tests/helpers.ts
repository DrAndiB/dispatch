import { Battle, type Commander, type Recording } from '../src/engine/battle.ts';
import { NORMAL, type Balance } from '../src/engine/config.ts';
import { quill } from '../src/engine/quill.ts';
import { BOTS } from '../src/bots/bots.ts';
import type { Command, Order, OrderKind, Route } from '../src/engine/types.ts';

export const idle: Commander = () => ({ orders: [] });
export const none: Command = { orders: [] };
export const balance = (over: Partial<Balance> = {}): Balance => ({ ...structuredClone(NORMAL), ...over });
let n = 0;
export function order(unit: string, kind: OrderKind, target: string, extra: Partial<Order> = {}, route: Route = 'fast'): { order: Order; route: Route } {
  return { order: { id: `t${n++}`, unit, kind, target, ...extra }, route };
}
export function play(seed: string, bot = 'sceptical', b: Balance = NORMAL, enemy: Commander = quill): Recording {
  const battle = new Battle(seed, enemy, b);
  while (!battle.over) battle.advance(BOTS[bot]!(battle));
  return battle.recording();
}
let cache: Recording[] | undefined;
/** A mixed set of finished battles, shared by the rule tests. */
export function sample(): Recording[] {
  cache ??= ['sceptical', 'trusting', 'random', 'deceiver'].flatMap((bot) => Array.from({ length: 10 }, (_, i) => play(`test-${bot}-${i}`, bot)));
  return cache;
}
