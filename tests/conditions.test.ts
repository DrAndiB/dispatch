import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Battle, truthForSimulation } from '../src/engine/battle.ts';
import type { Commander } from '../src/engine/battle.ts';
import { idle, none, order } from './helpers.ts';

const unit = (b: Battle, id: string) => truthForSimulation(b).units.find((u) => u.id === id)!;
/** a unit whose officer follows orders without peculiarities */
const obedient = (b: Battle): string => Object.values(b.view.units).find((u) => u.officer === 'trautz')!.id;

test('at a certain time', () => {
  const b = new Battle('time', idle);
  const id = obedient(b);
  b.advance({ orders: [order(id, 'hold', unit(b, id).at, { condition: { when: { type: 'time', tick: 20 }, then: { kind: 'march', target: 'priory' } } })] });
  b.advance(none); b.advance(none);
  assert.equal(unit(b, id).task.kind, 'hold');
  b.advance(none);
  assert.deepEqual(unit(b, id).task, { kind: 'march', target: 'priory' });
  assert.equal(unit(b, id).condition, undefined, 'a condition works once');
});

test('if an enemy is seen at a place', () => {
  const b = new Battle('seen', idle);
  const id = obedient(b);
  const t = truthForSimulation(b);
  for (const e of t.units) if (e.side === 'red') Object.assign(e, { at: 'manor', task: { kind: 'hold', target: 'manor' } });
  Object.assign(unit(b, id), { at: 'mill', task: { kind: 'hold', target: 'mill' } });
  b.advance({ orders: [order(id, 'hold', 'mill', { condition: { when: { type: 'enemyAt', place: 'bridge' }, then: { kind: 'withdraw', target: 'chapel' } } })] });
  assert.equal(unit(b, id).task.kind, 'hold');
  Object.assign(t.units.find((u) => u.side === 'red')!, { at: 'bridge', task: { kind: 'hold', target: 'bridge' } });
  b.advance(none);
  assert.deepEqual(unit(b, id).task, { kind: 'withdraw', target: 'chapel' });
});

test('if attacked', () => {
  const attack: Commander = (belief) => (belief.now === 0 ? { orders: Object.keys(belief.units).map((u) => order(u, 'attack', 'mill')) } : none);
  const b = new Battle('attacked', attack);
  const id = obedient(b);
  Object.assign(unit(b, id), { at: 'mill', task: { kind: 'hold', target: 'mill' } });
  b.advance({ orders: [order(id, 'hold', 'mill', { condition: { when: { type: 'attacked' }, then: { kind: 'withdraw', target: 'orchard' } } })] });
  while (!b.over && !truthForSimulation(b).events.some((e) => e.type === 'condition')) b.advance(none);
  const events = truthForSimulation(b).events;
  const fired = events.find((e) => e.type === 'condition')!;
  const fight = events.find((e) => e.type === 'fight' && e.units.includes(id))!;
  assert.equal(fired.tick, fight.tick, 'at once, without waiting for a rider');
  assert.equal(unit(b, id).task.kind, 'withdraw');
});
