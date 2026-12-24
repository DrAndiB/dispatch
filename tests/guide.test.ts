import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Recording } from '../src/engine/battle.ts';
import { beliefAtDawn } from '../src/engine/belief.ts';
import { NORMAL } from '../src/engine/config.ts';
import { topGaps } from '../src/engine/replay.ts';
import { clock, letterText, say } from '../src/text/render.ts';
import { STEPS, guideBattle, tipFor, type Tip } from '../src/ui/guide.ts';
import { none, order } from './helpers.ts';

const at = (tick: number): string => clock(tick, NORMAL);

test('the guided battle happens exactly as the adjutant says', () => {
  const b = guideBattle();
  const news = (since: number) => b.view.letters.filter((l) => l.arrivedAt > since).map((l) => ({ by: l.letter.officer, seen: at(l.letter.observedAt), l }));
  const pass = (n: number, command = none) => { const since = b.view.now; b.advance(command); for (let i = 1; i < n; i++) b.advance(none); return news(since); };
  const guns = (): boolean => b.view.guns.some((g) => g.tick > b.view.now - 6);

  const dawn = news(-1);
  assert.deepEqual(dawn.map((x) => x.by), ['trautz', 'pell', 'lindqvist']);
  assert.deepEqual(dawn.map((x) => x.l.letter.claims.enemies.map((e) => e.place)), [['barrow'], ['barrow'], ['barrow']]);
  assert.deepEqual(dawn.map((x) => x.l.letter.claims.enemies[0]!.men), [1200, 600, 612]);
  assert.deepEqual(b.view.sightings.map((s) => s.men), [612]);

  assert.deepEqual(pass(1, { orders: [order('b2', 'march', 'bridge')] }), []); // 09:30
  assert.ok(!guns());
  assert.deepEqual(pass(1), []); // 10:00
  assert.ok(!guns());
  assert.deepEqual(pass(1), []); // 10:30
  assert.ok(guns() && b.view.guns.every((g) => g.dir === 'n'));
  assert.deepEqual(pass(1).map((x) => [x.by, x.seen]), [['pell', '09:50']]); // 11:00
  assert.ok(!b.view.sightings.some((s) => s.place === 'bridge'), 'marching is what the game suggests, so the player has to choose Attack');
  assert.deepEqual(pass(1, { orders: [order('b3', 'attack', 'bridge', {}, 'safe')] }), []); // 11:30
  const first = pass(1); // 12:00
  assert.deepEqual(first.map((x) => [x.by, x.seen]), [['lindqvist', '10:25']]);
  assert.ok(first[0]!.l.letter.claims.fought.includes('bridge'));
  assert.deepEqual(pass(1), []); // 12:30
  const second = pass(1); // 13:00
  assert.deepEqual(second.map((x) => [x.by, x.seen, x.l.letter.reply?.answer]), [['lindqvist', '11:45', 'accepted']]);
  assert.deepEqual(pass(1), []); // 13:30
  assert.ok(guns());
  const last = pass(1); // 14:00
  assert.deepEqual(last.map((x) => [x.by, x.l.letter.topic]), [['pell', 'won']]);
  assert.match(letterText(last[0]!.l.letter, NORMAL, b.seed, 'infantry').footer, /see above/);
  assert.equal(b.view.keys['bridge']!.holder, 'blue');
  assert.ok(!b.over);
  b.advance(none); // 14:30
  assert.deepEqual(b.result, { outcome: 'victory', reason: 'dusk' });
  const r: Recording = b.recording();
  assert.ok(topGaps(r).some((g) => g.type === 'fightHidden' && g.unit === 'b2'), 'the replay shows what Pell kept quiet');
});

test('every step of the lesson and every tip has its text', () => {
  for (const s of STEPS) assert.ok(say(`guide/${s.id}`).length > 10);
  for (const t of ['hq', 'captured', 'conditions', 'decoy', 'fled', 'overdue']) assert.ok(say(`tips/${t}`).length > 10);
});

test('tips come when they matter, once, and false orders after the reason for them', () => {
  const v = beliefAtDawn('blue', [{ id: 'b1', officer: 'wren', type: 'infantry', men: 600, place: 'mill' }], 'priory', {}, 6);
  const seen = new Set<Tip>();
  const tip = (mode: Parameters<typeof tipFor>[1]): Tip | null => tipFor(v, mode, (t) => seen.has(t));
  const writing = { type: 'order', unit: 'b1', target: 'bridge', slot: 'target', route: 'safe', decoy: false } as const;
  assert.equal(tip({ type: 'idle' }), null);
  assert.equal(tip({ type: 'hq' }), 'hq');
  assert.equal(tip(writing), 'conditions');
  seen.add('conditions');
  v.now = 30;
  assert.equal(tip(writing), null);
  v.riders[0] = { id: 0, out: true, dueBack: 20 };
  assert.equal(tip({ type: 'idle' }), 'overdue');
  seen.add('overdue');
  assert.equal(tip({ type: 'idle' }), null);
  assert.equal(tip(writing), 'decoy');
  v.units['b1']!.state = 'fled';
  assert.equal(tip({ type: 'idle' }), 'fled');
});
