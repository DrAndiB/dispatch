import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDelivery, beliefAtDawn } from '../src/engine/belief.ts';
import type { UnitType } from '../src/engine/config.ts';
import type { Belief, Claims, Letter } from '../src/engine/types.ts';
import { sample } from './helpers.ts';

const start = (): Belief => beliefAtDawn('blue', [
  { id: 'b1', officer: 'trautz', type: 'cavalry', men: 400, place: 'ford' },
  { id: 'b2', officer: 'wren', type: 'infantry', men: 600, place: 'mill' },
], 'priory', {}, 6);
let n = 0;
const letter = (unit: string, observedAt: number, claims: Partial<Claims>): Letter => ({
  id: `${unit}:${n++}`, side: unit[0] === 'b' ? 'blue' : 'red', unit, officer: unit === 'b1' ? 'trautz' : 'wren', observedAt, writtenAt: observedAt,
  topic: 'sighting', nth: 0, claims: { enemies: [], clear: [], unseen: [], fought: [], ...claims },
});
const own = (b: Belief, tick: number, l: Letter): void => applyDelivery(b, { type: 'letter', tick, letter: l, own: true });
const captured = (b: Belief, tick: number, l: Letter, unitType: UnitType): void => applyDelivery(b, { type: 'capturedLetter', tick, letter: l, by: 'b1', unitType });
const at = (b: Belief, place: string): number[] => b.sightings.filter((s) => s.place === place).map((s) => s.men).sort((x, y) => x - y);

test('a letter that arrives late adds nothing where somebody has looked since', () => {
  const b = start();
  own(b, 20, letter('b2', 18, { enemies: [{ place: 'bridge', type: 'cavalry', men: 420 }], clear: ['barrow'] }));
  own(b, 24, letter('b1', 12, { enemies: [{ place: 'bridge', type: 'cavalry', men: 900 }, { place: 'barrow', type: 'artillery', men: 250 }, { place: 'abbey', type: 'infantry', men: 700 }] }));
  assert.deepEqual(at(b, 'bridge'), [420]);
  assert.deepEqual(at(b, 'barrow'), []);
  assert.deepEqual(at(b, 'abbey'), [700]);
});

test('a regiment known from a captured letter is not on the map twice', () => {
  const b = start();
  own(b, 20, letter('b1', 12, { enemies: [{ place: 'bridge', type: 'infantry', men: 1300 }, { place: 'bridge', type: 'infantry', men: 700 }] }));
  captured(b, 22, letter('r1', 14, { place: 'bridge', men: 680 }), 'infantry');
  assert.deepEqual(at(b, 'bridge'), [680, 1300]);
  assert.equal(b.letters.at(-1)!.unitType, 'infantry');
});

test('the map never mixes news of different ages about one place, except from captured letters', () => {
  let seen = 0;
  for (const r of sample()) for (const b of r.beliefs) {
    const ages = new Map<string, Set<number>>();
    for (const s of b.sightings) if (s.by !== 'captured') ages.set(s.place, (ages.get(s.place) ?? new Set()).add(s.asOf));
    for (const [place, a] of ages) {
      seen++;
      assert.equal(a.size, 1, `${r.seed} at ${b.now}: ${place} has news from ${[...a].join(' and ')}`);
    }
  }
  assert.ok(seen > 500);
});
