import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Battle, truthForSimulation } from '../src/engine/battle.ts';
import { quill } from '../src/engine/quill.ts';
import type { Belief, Command } from '../src/engine/types.ts';
import { BOTS } from '../src/bots/bots.ts';
import { sample } from './helpers.ts';

const src = resolve(import.meta.dirname, '../src');
const importsOf = (file: string): string[] =>
  [...readFileSync(file, 'utf8').matchAll(/from '(\.[^']+)'/g)].map((m) => resolve(dirname(file), m[1]!));
function reach(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file) || !file.endsWith('.ts')) return seen;
  seen.add(file);
  importsOf(file).forEach((f) => reach(f, seen));
  return seen;
}
const truth = [join(src, 'engine/truth.ts'), join(src, 'engine/officers.ts')];

test('commanders and belief cannot reach the truth, not even through other files', () => {
  for (const f of ['quill', 'planner', 'estimate', 'belief', 'types', 'map', 'config', 'rng']) {
    const all = reach(join(src, `engine/${f}.ts`));
    for (const t of truth) assert.ok(!all.has(t), `${f}.ts reaches ${t}`);
    assert.ok(!all.has(join(src, 'engine/battle.ts')), `${f}.ts reaches the battle`);
  }
});

test('the interface and the texts never import the truth', () => {
  for (const dir of ['ui', 'text']) for (const f of readdirSync(join(src, dir)).filter((x) => x.endsWith('.ts'))) {
    const file = join(src, dir, f);
    assert.ok(!importsOf(file).some((i) => truth.includes(i)), `${f} imports the truth`);
    assert.ok(!readFileSync(file, 'utf8').includes('truthForSimulation'), `${f} uses truthForSimulation`);
  }
});

test('the recording is locked until the battle is over, and the view is only a copy', () => {
  const battle = new Battle('lock', quill);
  assert.throws(() => battle.recording(), /secret/);
  battle.view.units.b1!.place = 'manor';
  assert.notEqual(battle.view.units.b1!.place, 'manor');
});

test('fairness rule 4: the enemy decides the same when the truth is changed behind its back', () => {
  let decided = 0;
  for (let i = 0; i < 12; i++) for (const turn of [0, 3, 6, 9]) {
    const decisions = [false, true].map((tamper) => {
      const seen: string[] = [];
      const battle = new Battle(`tamper-${i}`, (b, bal, rng) => { const c: Command = quill(b, bal); void rng; seen.push(JSON.stringify(c)); return c; });
      while (!battle.over && battle.turn < turn) battle.advance(BOTS.sceptical!(battle));
      if (battle.over) return null;
      const command = BOTS.sceptical!(battle);
      if (tamper) {
        for (const u of truthForSimulation(battle).units) if (u.side === 'blue') Object.assign(u, { at: 'priory', to: null, done: 0, men: 1, morale: 30 });
      }
      battle.advance(command);
      return seen.at(-1)!;
    });
    if (decisions[0] === null) continue;
    assert.equal(decisions[0], decisions[1]);
    if (decisions[0] !== '{"orders":[]}') decided++;
  }
  assert.ok(decided > 10, `the test must cover real decisions, got ${decided}`);
});

test('the enemy knows a captured order only after a patrol has brought it', () => {
  let count = 0;
  for (const r of sample()) for (const e of r.events) {
    if (e.type !== 'riderCaught' || e.side !== 'blue' || !e.order) continue;
    const id = e.order.id;
    for (const b of r.enemyBeliefs) {
      const c: Belief['capturedOrders'][number] | undefined = b.capturedOrders.find((x) => x.order.id === id);
      if (c) { assert.ok(c.arrivedAt > e.tick); count++; }
    }
  }
  assert.ok(count > 0);
});
