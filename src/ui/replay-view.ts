// After the battle: the truth next to the player's map, moment by moment.
import { TICKS_PER_TURN, type Balance } from '../engine/config.ts';
import type { Recording } from '../engine/battle.ts';
import { causeOf, topGaps, type Gap } from '../engine/replay.ts';
import type { Belief } from '../engine/types.ts';
import { causeText, gapText } from '../text/explain.ts';
import { clock, officerName, say } from '../text/render.ts';
import { between, mapSvg, spot, type MapData, type Piece } from './map-view.ts';

/** What the player's map showed at that moment. */
export function beliefMap(b: Belief, balance: Balance, tick = b.now): MapData {
  const age = (t: number): number => Math.max(0.3, 1 - ((tick - t) / TICKS_PER_TURN) * 0.09);
  const pieces: Piece[] = Object.values(b.units).map((u) => ({
    side: 'blue', type: u.type, at: spot(u.place), label: officerName(u.officer), note: clock(Math.max(0, u.asOf), balance), unit: u.id,
    opacity: age(u.asOf), fled: u.state === 'fled', fighting: u.fighting && u.state !== 'fled', fresh: u.heardAt === b.now && b.now > 0 && !u.byEye,
  }));
  for (const s of b.sightings) pieces.push({
    side: 'red', type: s.type, at: spot(s.place), label: String(s.men), note: clock(s.asOf, balance), opacity: age(s.asOf), fresh: s.heardAt === b.now && s.by !== 'eye',
  });
  return { pieces, hq: [{ side: 'blue', at: spot(b.hq) }, ...(b.enemyHq ? [{ side: 'red' as const, at: spot(b.enemyHq.place) }] : [])], keys: Object.fromEntries(Object.entries(b.keys).map(([k, v]) => [k, v.holder])) };
}
export function truthMap(r: Recording, tick: number): MapData {
  const t = r.truth[Math.min(tick, r.truth.length - 1)]!;
  return {
    pieces: t.units.filter((u) => u.state !== 'fled').map((u) => {
      const i = r.units.find((x) => x.id === u.id)!;
      return { side: i.side, type: i.type, at: between(u.at, u.to, u.done), label: i.side === 'blue' ? officerName(i.officer) : String(u.men), opacity: 1, fighting: u.fighting };
    }),
    hq: [{ side: 'blue', at: spot(t.hq.blue) }, { side: 'red', at: spot(t.hq.red) }],
    keys: t.keys, riders: t.riders.map((x) => ({ at: between(x.at, x.to, x.done), side: x.side })),
  };
}
export interface ReplayState { tick: number; playing: boolean }

export function replayHtml(r: Recording, b: Balance, s: ReplayState, gaps: Gap[]): string {
  return `<div class="screen replay">
    <header class="result ${r.outcome}"><h1>${say(`app/${r.outcome}`)}</h1><p>${causeText(causeOf(r), r, b)}</p></header>
    <div class="twin" id="twin">${twinHtml(r, b, s.tick)}</div>
    <div class="scrub"><button class="round" data-do="play">${say(s.playing ? 'app/pause' : 'app/play')}</button>
      <input type="range" id="slider" min="0" max="${r.truth.length - 1}" value="${s.tick}" aria-label="${say('app/whatHappened')}"/></div>
    <section class="gaps"><h2>${say(gaps.length ? 'app/gapsTitle' : 'app/noGaps')}</h2>
      ${gaps.map((g) => `<button class="gap" data-do="jump" data-tick="${g.tick}" data-gap="${g.type}"${'unit' in g ? ` data-unit="${g.unit}"` : ''}>${gapText(g, r, b)}</button>`).join('')}</section>
    <footer class="row"><button data-do="home">${say('app/home')}</button><button data-do="copyLog">${say('app/copyLog')}</button><button class="primary" data-do="new">${say('app/again')}</button></footer>
    <div id="logbox"></div><div id="coach"></div></div>`;
}
export function twinHtml(r: Recording, b: Balance, tick: number): string {
  const belief = r.beliefs[Math.min(Math.floor(tick / TICKS_PER_TURN), r.beliefs.length - 1)]!;
  return `<figure>${mapSvg({ ...beliefMap(belief, b, tick), labels: false })}<figcaption>${say('app/yourMap')}</figcaption></figure>
    <div class="now">${clock(tick, b)}</div>
    <figure>${mapSvg({ ...truthMap(r, tick), labels: false })}<figcaption>${say('app/truth')}</figcaption></figure>`;
}
export { topGaps };
