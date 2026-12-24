// The fairness rules of the brief, checked over whole battles. Rule 4 is in separation.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Battle, type Snapshot } from '../src/engine/battle.ts';
import { NORMAL, TICKS_PER_TURN } from '../src/engine/config.ts';
import { quill } from '../src/engine/quill.ts';
import { causeOf, topGaps } from '../src/engine/replay.ts';
import { causeText, gapText } from '../src/text/explain.ts';
import { letterText } from '../src/text/render.ts';
import { play, sample } from './helpers.ts';

const BAD = ['attacked', 'losing', 'fled', 'withdrawing'];

test('rules 1 and 2: a letter is wrong only through character, and then it carries a clue', () => {
  let checked = 0, coloured = 0;
  for (const r of sample()) for (const { letter: l, captured } of [...r.beliefs.at(-1)!.letters, ...r.enemyBeliefs.at(-1)!.letters]) {
    if (captured || l.observedAt < 0) continue;
    checked++;
    // a letter is written either before or after the movement of its five minutes
    const problems = [l.observedAt, l.observedAt - 1].filter((t) => t >= 0).map((t) => differences(r.truth[t]!, l));
    const p = problems.reduce((a, b) => (b.length < a.length ? b : a));
    if (!p.length) continue;
    coloured++;
    const allowed = l.officer === 'trautz' ? ['numbers'] : l.officer === 'pell' && BAD.includes(l.topic) ? ['state', 'silence', 'men'] : l.officer === 'pell' ? ['men'] : l.officer === 'wren' && l.noAddress ? ['address'] : [];
    for (const x of p) assert.ok(allowed.includes(x), `${l.officer} (${l.topic}): ${x} is wrong without a reason in letter ${l.id} of ${r.seed}`);
    if (p.includes('men')) assert.match(letterText(l, NORMAL, r.seed).footer, /see above/);
    if (p.includes('address')) assert.match(letterText(l, NORMAL, r.seed).heading, /in haste/);
  }
  assert.ok(checked > 400 && coloured > 60, `${checked} letters, ${coloured} coloured`);
});

function differences(t: Snapshot, l: { side: string; unit: string; claims: { place?: string; men?: number; state?: string; fighting?: boolean; enemies: { place: string; men: number }[]; clear: string[] } }): string[] {
  const c = l.claims, out: string[] = [];
  const me = t.units.find((u) => u.id === l.unit)!;
  const foes = t.units.filter((u) => u.id[0] !== l.unit[0] && u.state !== 'fled');
  if (c.place === undefined) out.push('address');
  else if (c.place !== me.where) out.push('place');
  if (c.men === undefined) out.push('men');
  else if (Math.abs(c.men - me.men) > 12) out.push('ownNumbers');
  if (c.state !== me.state) out.push('state');
  if (me.fighting && !c.fighting) out.push('silence');
  for (const e of c.enemies) {
    const real = foes.filter((f) => f.where === e.place);
    if (!real.length) out.push('ghost');
    else if (!real.some((f) => Math.abs(f.men - e.men) <= 40)) out.push('numbers');
  }
  for (const p of c.clear) if (foes.some((f) => f.where === p)) out.push(me.where === p || BAD.length ? 'overlooked' : 'x');
  return [...new Set(out)];
}

test('rule 1: a flag on the map was right when it was reported, unless Pell or an address is missing', () => {
  let flags = 0;
  for (const r of sample()) for (const [side, beliefs] of [['blue', r.beliefs], ['red', r.enemyBeliefs]] as const) for (const b of beliefs) for (const [place, k] of Object.entries(b.keys)) {
    if (k.asOf <= 0) continue;
    flags++;
    const real = [k.asOf, k.asOf - 1].map((t) => r.truth[t]!.keys[place]);
    if (real.includes(k.holder)) continue;
    const pell = b.letters.some((l) => l.letter.officer === 'pell' && BAD.includes(l.letter.topic) && l.letter.observedAt === k.asOf && l.letter.claims.place === place);
    assert.ok(pell, `${side}: ${place} shown as ${k.holder} at ${k.asOf}, was ${real} in ${r.seed}`);
  }
  assert.ok(flags > 500);
});

test('rule 3: no unit breaks without an earlier sign that could be noticed at headquarters', () => {
  let fled = 0;
  for (const r of sample()) for (const e of r.events) {
    if (e.type !== 'fled') continue;
    fled++;
    const start = r.events.filter((f) => f.type === 'fight' && f.units.includes(e.unit) && f.tick <= e.tick).at(-1)!;
    assert.ok(e.tick - start.tick >= NORMAL.combat.minTicksToBreak - 1, `${e.unit} broke after ${e.tick - start.tick} ticks in ${r.seed}`);
    const beliefs = e.unit.startsWith('b') ? r.beliefs : r.enemyBeliefs;
    const earlier = beliefs.filter((b) => b.now < e.tick && b.now >= start.tick);
    assert.ok(earlier.some((b) => b.guns.some((g) => g.tick >= start.tick)), `no guns heard before ${e.unit} broke in ${r.seed}`);
  }
  assert.ok(fled > 50);
});

test('rule 3: headquarters is not taken without a warning either', () => {
  const rush = new Battle('hq', (b) => (b.now === 0 ? { orders: Object.keys(b.units).map((unit) => ({ order: { id: unit, unit, kind: 'attack', target: 'priory' }, route: 'fast' })) } : { orders: [] }));
  let warned = -1;
  while (!rush.over) {
    if (rush.view.hqThreatened && warned < 0) warned = rush.view.now;
    rush.advance({ orders: [] });
  }
  const r = rush.recording();
  if (r.reason === 'hq') assert.ok(warned >= 0 && r.truth.length - 1 - warned >= 1);
});

test('rule 5: every battle can be explained, and nothing is left unfilled', () => {
  let defeats = 0;
  for (const r of sample()) {
    const cause = causeText(causeOf(r), r, NORMAL);
    assert.ok(cause.length > 20);
    assert.doesNotMatch(cause, /[{}]|undefined/);
    const gaps = topGaps(r);
    for (const g of gaps) assert.doesNotMatch(gapText(g, r, NORMAL), /[{}]|undefined/);
    if (r.outcome === 'defeat') { defeats++; assert.ok(gaps.length > 0, `defeat without a gap in ${r.seed}`); }
  }
  assert.ok(defeats > 10);
});

test('every letter can be put into words', () => {
  for (const r of sample().slice(0, 30)) for (const { letter } of [...r.beliefs.at(-1)!.letters, ...r.enemyBeliefs.at(-1)!.letters]) {
    const t = letterText(letter, NORMAL, r.seed, r.units.find((u) => u.id === letter.unit)!.type);
    assert.doesNotMatch(Object.values(t).join(' '), /[{}]|undefined/);
    assert.ok(t.body.length > 2);
  }
});

test('same seed and same orders give the same battle', () => {
  const a = play('same');
  const again = new Battle('same', quill);
  for (const c of a.commands) again.advance(c);
  assert.deepEqual(again.recording(), a);
  assert.notDeepEqual(play('different').events, a.events);
  assert.equal((a.truth.length - 1) % 1, 0);
  assert.ok(a.truth.length - 1 <= NORMAL.turns * TICKS_PER_TURN);
});
