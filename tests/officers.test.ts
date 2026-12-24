import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Battle, truthForSimulation, type Recording } from '../src/engine/battle.ts';
import { NORMAL } from '../src/engine/config.ts';
import type { Letter, OfficerId } from '../src/engine/types.ts';
import { lookup, letters as texts } from '../src/text/render.ts';
import { balance, idle, none, order, sample } from './helpers.ts';

const safeRoads = balance({ woodsLossPerTurn: 0, lossAtEnemyPlace: 0 });
export const lettersOf = (r: Recording, officer?: OfficerId): Letter[] =>
  r.beliefs.at(-1)!.letters.filter((l) => !l.captured && l.letter.observedAt >= 0 && (!officer || l.letter.officer === officer)).map((l) => l.letter);
const BAD = ['attacked', 'losing', 'fled', 'withdrawing'];

test('Trautz roughly doubles the numbers', () => {
  const ratios: number[] = [];
  for (const r of sample()) for (const l of lettersOf(r, 'trautz')) for (const e of l.claims.enemies) {
    const real = [0, 1].flatMap((d) => r.truth[Math.max(0, l.observedAt - d)]!.units).filter((u) => u.id.startsWith('r') && u.where === e.place).map((u) => e.men / u.men);
    ratios.push(real.reduce((a, b) => (Math.abs(b - 2.05) < Math.abs(a - 2.05) ? b : a)));
  }
  assert.ok(ratios.length > 30);
  const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
  assert.ok(mean > 1.8 && mean < 2.3, `mean ${mean}`);
});

test('Lindqvist is exact and always one turn late', () => {
  let n = 0;
  for (const r of sample()) for (const l of lettersOf(r, 'lindqvist')) {
    n++;
    assert.equal(l.writtenAt - l.observedAt, NORMAL.officers.lindqvistDelay);
    const arrived = r.beliefs.at(-1)!.letters.find((x) => x.letter.id === l.id)!.arrivedAt;
    assert.ok(arrived >= l.writtenAt);
  }
  assert.ok(n > 30);
});

test('Pell never reports bad news, but the wording gives it away', () => {
  let bad = 0;
  for (const r of sample()) for (const l of lettersOf(r, 'pell')) {
    if (!BAD.includes(l.topic)) continue;
    bad++;
    assert.equal(l.claims.state, 'steady');
    assert.equal(l.claims.fighting, false);
    assert.equal(l.claims.enemies.length, 0);
    assert.ok(l.reply, 'the own rider stays at home when there is trouble');
  }
  assert.ok(bad > 5, `only ${bad} cases`);
  const all = (topics: string[]): string[] => topics.flatMap((t) => lookup(texts, `officers/pell/${t}`) as string[]);
  const harmless = new Set(all(['quiet', 'sighting', 'arrived', 'marching', 'won', 'winning', 'attacking']));
  for (const line of all(BAD)) assert.ok(!harmless.has(line), `ambiguous: ${line}`);
});

test('Orlando ignores the first order to withdraw and obeys the second', () => {
  const battle = new Battle('orlando', idle, safeRoads);
  battle.advance(none);
  const u = Object.values(battle.view.units).find((x) => x.officer === 'orlando')!;
  const task = () => truthForSimulation(battle).units.find((x) => x.id === u.id)!.task;
  battle.advance({ orders: [order(u.id, 'withdraw', 'priory')] });
  for (let i = 0; i < 4; i++) battle.advance(none);
  assert.equal(battle.view.sent[0]!.answer, 'ignoredWithdraw');
  assert.notEqual(task().kind, 'withdraw');
  battle.advance({ orders: [order(u.id, 'withdraw', 'priory')] });
  for (let i = 0; i < 4; i++) battle.advance(none);
  assert.equal(battle.view.sent[1]!.answer, 'obeyedSecondWithdraw');
  assert.equal(task().target, 'priory');
});

test('Wren sometimes acts alone, and then forgets the address', () => {
  let alone = 0, without = 0;
  for (const r of sample()) {
    const wren = r.units.find((u) => u.officer === 'wren')!.id;
    const own = r.events.filter((e) => e.type === 'ownAccount');
    alone += own.length;
    for (const e of own) assert.equal(e.unit, wren);
    for (const l of lettersOf(r)) {
      if (l.noAddress) {
        without++;
        assert.equal(l.officer, 'wren');
        assert.equal(l.claims.place, undefined);
        assert.ok(own.some((e) => e.tick <= l.observedAt));
      } else assert.ok(l.claims.place);
    }
  }
  assert.ok(alone > 5 && without > 3, `alone ${alone}, without address ${without}`);
});

test('a false order is recognised by the own officer and changes nothing', () => {
  const battle = new Battle('false', idle, safeRoads);
  battle.advance(none);
  const u = Object.values(battle.view.units)[0]!;
  const before = structuredClone(truthForSimulation(battle).units.find((x) => x.id === u.id)!.task);
  battle.advance({ orders: [order(u.id, 'attack', 'manor', { decoy: true })] });
  for (let i = 0; i < 4; i++) battle.advance(none);
  assert.equal(battle.view.sent[0]!.answer, 'decoy');
  if (u.officer !== 'wren') assert.deepEqual(truthForSimulation(battle).units.find((x) => x.id === u.id)!.task, before);
});
