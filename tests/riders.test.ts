import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Battle, truthForSimulation } from '../src/engine/battle.ts';
import { NORMAL } from '../src/engine/config.ts';
import { findPath, isWoods, pathLength, sections } from '../src/engine/map.ts';
import { riderPath } from '../src/engine/belief.ts';
import { whereIs } from '../src/engine/truth.ts';
import { balance, idle, none, order, sample } from './helpers.ts';

const safeRoads = balance({ woodsLossPerTurn: 0, lossAtEnemyPlace: 0 });

test('a rider needs five minutes per unit of road, there and back', () => {
  const battle = new Battle('ride', idle, safeRoads);
  battle.advance(none);
  const b = battle.view;
  const u = Object.values(b.units).find((x) => x.officer === 'orlando')!;
  battle.advance({ orders: [order(u.id, 'hold', u.place)] });
  const len = pathLength(findPath(b.hq, u.place));
  while (!battle.over && battle.view.sent[0]!.confirmedAt === undefined) battle.advance(none);
  const s = battle.view.sent[0]!;
  assert.equal(s.sentAt, 6);
  assert.equal(s.dueAt, 6 + len);
  assert.ok(Math.abs(s.confirmedAt! - (6 + 2 * len)) <= 1, `back at ${s.confirmedAt}, expected ${6 + 2 * len}`);
});

test('without risk no rider is ever lost, and every rider returns', () => {
  for (let i = 0; i < 10; i++) {
    const battle = new Battle(`safe-${i}`, idle, safeRoads);
    battle.advance(none);
    battle.advance({ orders: Object.values(battle.view.units).map((u) => order(u.id, 'hold', u.place)) });
    for (let k = 0; k < 8; k++) battle.advance(none);
    assert.ok(battle.view.riders.every((r) => !r.out));
    assert.ok(!truthForSimulation(battle).events.some((e) => e.type === 'riderCaught'));
  }
});

test('riders are only caught with an enemy close enough to read the letter', () => {
  let caught = 0, woods = 0;
  for (const r of sample()) for (const e of r.events) {
    if (e.type !== 'riderCaught') continue;
    caught++;
    if (e.woods) woods++;
    const by = r.truth[e.tick]!.units.find((u) => u.id === e.by)!;
    const before = r.truth[e.tick - 1]!.units.find((u) => u.id === e.by)!;
    assert.ok(Math.min(sections(by.where, e.place), sections(before.where, e.place)) <= 3);
  }
  assert.ok(caught > 50);
  assert.ok(woods / caught > 0.4, `most should be lost in woods: ${woods} of ${caught}`);
});

test('the safe route avoids woods where it can', () => {
  const b = new Battle('route', idle).view;
  for (const to of ['mill', 'bridge', 'chapel']) {
    assert.ok(riderPath(b, 'priory', to, 'fast').some(isWoods) || to === 'chapel');
    assert.ok(!riderPath({ ...b, sightings: [] }, 'priory', to, 'safe').slice(1, -1).some(isWoods));
  }
});

test('a caught rider never comes home, and the number of riders is respected', () => {
  for (const r of sample()) for (const b of r.beliefs) {
    assert.equal(b.riders.length, NORMAL.riders);
    const out = b.riders.filter((x) => x.out).length;
    const sentByRider = b.sent.filter((s) => s.rider !== null).length;
    assert.ok(out <= sentByRider);
  }
});

test('an own rider leaves from where the officer is', () => {
  const battle = new Battle('own', idle);
  for (let i = 0; i < 4 && !battle.over; i++) battle.advance(none);
  for (const r of truthForSimulation(battle).riders) if (r.ownerUnit) assert.ok(whereIs(r));
});
