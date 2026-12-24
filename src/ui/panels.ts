// The battle screen: top bar, map and the panel under the thumb. Pure functions from state to HTML.
import { MINUTES_PER_TICK, NORMAL, TICKS_PER_TURN } from '../engine/config.ts';
import { isOverdue, marchTicks, presumedOrder, riderPath } from '../engine/belief.ts';
import { KEYS, PLACE, isWoods, pathLength, type PlaceId } from '../engine/map.ts';
import type { Belief, Condition, Order, OrderKind, RiderBelief, Route, Task, UnitBelief } from '../engine/types.ts';
import { clock as clockOf, fill, letterText, letters, lookup, officerName, placeName, quillOrderText, regimentName, say, sentences, upperFirst } from '../text/render.ts';
import { along, mapSvg, riderFigure, spot, type MapData } from './map-view.ts';
import { beliefMap } from './replay-view.ts';
import type { Session } from './session.ts';

export type Slot = 'target' | 'condPlace' | 'thenTarget';
interface CondDraft { when: Condition['type']; place?: PlaceId; tick: number; then: { kind: OrderKind; target?: PlaceId } }
export type Mode =
  | { type: 'idle' }
  | { type: 'order'; unit: string; kind?: OrderKind; target?: PlaceId; cond?: CondDraft; slot: Slot; route: Route; decoy: boolean }
  | { type: 'place'; place: PlaceId }
  | { type: 'choose'; place: PlaceId }
  | { type: 'letters'; ids: string[]; i: number }
  | { type: 'hq'; place?: PlaceId }
  | { type: 'archive'; filter: string };
type OrderMode = Extract<Mode, { type: 'order' }>;

const VERBS: OrderKind[] = ['march', 'hold', 'attack', 'support', 'withdraw'];
export const T = (k: string, slots?: Record<string, string | number>): string => say(`app/${k}`, slots);
export const clock = (tick: number): string => clockOf(tick, NORMAL);
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
export function btn(action: string, label: string, cls = '', data: Record<string, string | number> = {}, disabled = false): string {
  const attrs = Object.entries(data).map(([k, v]) => `data-${k}="${v}"`).join(' ');
  return `<button class="${cls}" data-do="${action}" ${attrs} ${disabled ? 'disabled' : ''}>${label}</button>`;
}
const closer = (): string => `<div class="side">${btn('cancel', '✕', 'small')}</div>`;
function duration(ticks: number): string {
  const m = Math.round(ticks) * MINUTES_PER_TICK, h = Math.floor(m / 60);
  return h === 0 ? T('minutes', { m }) : m % 60 === 0 ? T('hoursOnly', { h }) : T('hours', { h, m: m % 60 });
}
const taskText = (t: Task): string => `${lowerFirst(say(`verbs/${t.kind}`))} ${placeName(t.target)}`;
export function orderText(o: Order): string {
  const c = o.condition;
  if (!c) return taskText(o);
  const when = c.when.type === 'attacked' ? say('conditions/attacked')
    : c.when.type === 'time' ? say('conditions/time', { time: clock(c.when.tick) })
      : say('conditions/enemyAt', { place: placeName(c.when.place) });
  return `${taskText(o)}. ${when}: ${taskText(c.then)}`;
}

/** Riders are drawn where they should be. Where they really are, nobody at headquarters knows. */
export function riderSpot(r: RiderBelief, tick: number): [number, number] | null {
  if (!r.out || r.sentAt === undefined || tick > r.dueBack!) return null;
  return tick <= r.arriveAt! ? along(r.path!, tick - r.sentAt) : along(r.backPath!, tick - r.arriveAt!);
}
function mapData(s: Session, mode: Mode): MapData {
  const v = s.view, d = beliefMap(v, NORMAL);
  const arrows: NonNullable<MapData['arrows']> = [];
  for (const u of Object.values(v.units)) {
    const o = presumedOrder(v, u.id);
    if (!o || u.state === 'fled' || o.answer === 'ignoredWithdraw' || o.answer === 'tooLate') continue;
    arrows.push({ from: spot(u.place), to: o.order.target, faint: o.confirmedAt === undefined });
  }
  for (const { order } of s.draft.orders) arrows.push({ from: spot(v.units[order.unit]!.place), to: order.target, faint: false, draft: true });
  d.marked = [];
  if (mode.type === 'order') {
    for (const p of d.pieces) p.selected = p.unit === mode.unit;
    if (mode.target) arrows.push({ from: spot(v.units[mode.unit]!.place), to: mode.target, faint: false, draft: true });
  } else if ((mode.type === 'place' || mode.type === 'choose' || mode.type === 'hq') && mode.place) d.marked = [mode.place];
  else if (mode.type === 'letters') {
    const id = mode.ids[mode.i];
    const l = v.letters.find((x) => x.letter.id === id)?.letter;
    if (l) d.marked = [...(l.claims.place ? [l.claims.place] : []), ...l.claims.enemies.map((e) => e.place)];
  }
  d.arrows = arrows;
  d.choosing = mode.type === 'order' || mode.type === 'hq';
  d.riders = v.riders.flatMap((r) => {
    const at = riderSpot(r, v.now);
    return at ? [{ at, side: 'blue' as const }] : [];
  });
  return d;
}

export function battleHtml(s: Session, mode: Mode): string {
  const v = s.view, left = s.turnsLeft;
  const held = (side: 'blue' | 'red'): number => KEYS.filter((k) => v.keys[k]!.holder === side).length;
  const mine = held('blue'), theirs = held('red');
  return `<div class="screen battle"><header class="top"><strong id="clock">${clock(v.now)}</strong><span>${left === 1 ? T('lastTurn') : T('turnsLeft', { n: left })}</span>
      ${s.guided ? btn('skipGuide', say('guide/skip'), 'plain') : ''}<span class="score"><b class="blue">${mine}</b><b class="nobody">${3 - mine - theirs}</b><b class="red">${theirs}</b></span></header>
    <div class="mapbox">${mapSvg(mapData(s, mode))}</div><div id="coach"></div><div class="panel" id="panel">${panel(s, mode)}</div></div>`;
}
function panel(s: Session, mode: Mode): string {
  switch (mode.type) {
    case 'letters': return lettersPanel(s, mode);
    case 'order': return orderPanel(s, mode);
    case 'place': return placePanel(s, mode.place);
    case 'choose': return choosePanel(s, mode.place);
    case 'hq': return hqPanel(s, mode.place);
    case 'archive': return archive(s, mode.filter);
    default: return idlePanel(s);
  }
}

function idlePanel(s: Session): string {
  const v = s.view, n = s.draft.orders.length;
  const dirs = [...new Set(v.guns.filter((g) => g.tick > v.now - TICKS_PER_TURN).map((g) => say(`directions/${g.dir}`)))];
  const routed = Object.keys(v.enemyRouted).length;
  const notes = [
    v.hqThreatened ? `<p class="alarm">${T('hqThreat')}</p>` : '',
    dirs.length ? `<p class="guns">${T('guns', { dirs: dirs.join(' and ') })}</p>` : '',
    routed ? `<p>${T('enemyRouted', { n: routed })}</p>` : '',
    v.hqMovingTo ? `<p>${T('hqMoving', { place: placeName(v.hqMovingTo) })}</p>` : '',
    s.dawn ? `<p class="hint">${T('dawn')}</p>` : '',
    !n && !s.draft.moveHq ? `<p class="hint">${T('idle')}</p>` : '',
  ].join('');
  const drafts = s.draft.orders.map(({ order }, i) => {
    const text = `<b>${officerName(v.units[order.unit]!.officer)}:</b> ${esc(orderText(order))}${order.decoy ? ` <em>(${lowerFirst(T('decoy'))})</em>` : ''}`;
    return `<li><span>${text}</span>${btn('undraft', '✕', 'small', { i })}</li>`;
  }).join('') + (s.draft.moveHq ? `<li><span>${T('hqMoving', { place: placeName(s.draft.moveHq) })}</span>${btn('unhq', '✕', 'small')}</li>` : '');
  const go = s.dawn ? T('begin') : n ? T('sendAndGo', { n }) : T('halfHour');
  return `<div class="notes">${notes}${drafts ? `<ul class="drafts">${drafts}</ul>` : ''}</div>${riderRow(s)}
    <div class="row">${btn('archive', T('letters') + (s.unread.length ? ` (${s.unread.length})` : ''), s.unread.length ? 'alert' : '')}${btn('hq', T('hq'))}</div>
    <div class="row main">${s.dawn ? '' : btn('wait', T('waitNews'))}${btn('go', go, 'primary')}</div>`;
}
function riderRow(s: Session): string {
  const v = s.view;
  let drafted = s.dawn ? 0 : s.draft.orders.length;
  const cells = v.riders.map((r) => {
    const late = isOverdue(v, r.id), leaving = !r.out && drafted-- > 0;
    const cls = r.out ? (late ? 'late' : 'out') : leaving ? 'leaving' : 'home';
    const text = r.out ? (late ? T('riderOverdue') : clock(r.dueBack!)) : T('riderHome');
    return `<span class="${cls}"><svg viewBox="-3.4 -3.6 6.8 5.6">${riderFigure('blue')}</svg><small>${text}</small></span>`;
  });
  return `<div class="riders" aria-label="${T('riders')}">${cells.join('')}</div>`;
}

function newsOf(u: UnitBelief): string {
  const letter = u.noAddress ? ` <em>${T('newsNoAddress', { time: clock(u.heardAt) })}</em>` : '';
  if (u.asOf === 0) return `${T('dawnNews')}: ${placeName(u.place)}.${letter}`;
  const line = T('newsLine', {
    time: clock(u.asOf), place: placeName(u.place), state: say(`states/${u.state}`),
    men: u.men === undefined ? T('newsMenUnknown') : T('newsMen', { men: u.men }), fighting: u.fighting ? T('newsFighting') : '',
  });
  return `${line}.${letter}${u.byEye ? ` <em>${T('newsEye')}</em>` : ''}`;
}
function statusOf(v: Belief, unit: string): string {
  const sent = presumedOrder(v, unit);
  if (!sent) return '';
  const slots = { time: clock(sent.sentAt), order: orderText(sent.order), back: clock(sent.sentAt + 2 * (sent.dueAt - sent.sentAt)) };
  if (sent.answer === 'ignoredWithdraw') return T('refused', slots);
  if (sent.rider === null || sent.confirmedAt !== undefined) return T('confirmed', slots);
  return v.now > sent.sentAt + 2 * (sent.dueAt - sent.sentAt) ? T('overdue', slots) : T('underWay', slots);
}
function orderPanel(s: Session, m: OrderMode): string {
  const v = s.view, u = v.units[m.unit]!, status = statusOf(v, u.id);
  const head = `<div class="who unit"><div><b>${officerName(u.officer)}</b> <span>${T('unitLine', { type: say(`types/${u.type}`), men: u.menAtDawn })}</span></div>
    <div class="side">${u.letterId ? btn('read', T('readLetter'), 'small', { id: u.letterId }) : ''}${btn('cancel', '✕', 'small')}</div></div>
    <p class="news">${sentences(newsOf(u))}${status ? ` ${esc(status)}` : ''}</p>`;
  if (u.state === 'fled') return `${head}<p>${T('ownFled')}</p>`;
  const kind = m.kind ?? guessKind(s, u, m.target);
  const verbs = (chosen: OrderKind, slot: string): string =>
    `<div class="verbs">${VERBS.map((k) => btn('verb', say(`verbs/${k}`).replace(/ to$/, ''), k === chosen ? 'on' : '', { k, slot })).join('')}</div>`;
  const gap = (slot: Slot, p?: PlaceId): string => btn('slot', p ? placeName(p) : T('tapTarget'), `gapslot${m.slot === slot ? ' active' : ''}`, { slot });
  const march = m.target && m.target !== u.place ? ` ${T('march', { time: duration(marchTicks(NORMAL, u.type, u.place, m.target)) })}` : '';
  const main = `${verbs(kind, 'main')}<p class="sentence">${say(`verbs/${kind}`)} ${gap('target', m.target)}</p>${m.cond && !m.decoy ? '' : `<p class="hint">${say(`verbHelp/${kind}`)}${march}</p>`}`;
  const ready = !!m.target && (!m.cond || m.decoy || (!!m.cond.then.target && (m.cond.when !== 'enemyAt' || !!m.cond.place)));
  const none = s.freeRiders <= 0;
  return `${head}${main}${m.target && !m.decoy ? conditionPart(m, gap, verbs) : ''}${!s.dawn && m.target ? routePart(v, u, m) : ''}
    <div class="row main">${btn('give', none ? T('noRider') : T(s.dawn ? 'giveDawn' : 'give'), 'primary', {}, !ready || none)}</div>`;
}
function conditionPart(m: OrderMode, gap: (slot: Slot, p?: PlaceId) => string, verbs: (k: OrderKind, slot: string) => string): string {
  const c = m.cond;
  if (!c) {
    return `<div class="row conds">${btn('cond', `${upperFirst(T('condAttacked'))} …`, '', { c: 'attacked' })}${btn('cond', `${upperFirst(T('condEnemy'))} …`, '', { c: 'enemyAt' })}${btn('cond', T('condTimeButton'), '', { c: 'time' })}</div>`;
  }
  const when = c.when === 'attacked' ? upperFirst(T('condAttacked'))
    : c.when === 'enemyAt' ? `${upperFirst(T('condEnemy'))} ${gap('condPlace', c.place)}`
      : `${upperFirst(T('condTime'))} ${btn('earlier', '−', 'small')} <b>${clock(c.tick)}</b> ${btn('later', '+', 'small')}`;
  return `<div class="cond"><p class="sentence">${when}, ${T('then')} ${lowerFirst(say(`verbs/${c.then.kind}`))} ${gap('thenTarget', c.then.target)}</p>${btn('uncond', '✕', 'small drop')}${verbs(c.then.kind, 'then')}</div>`;
}
function routePart(v: Belief, u: UnitBelief, m: OrderMode): string {
  const option = (r: Route): string => {
    const path = riderPath(v, v.hq, u.place, r), woods = path.filter(isWoods).map(placeName);
    const info = T('routeInfo', { time: duration(pathLength(path)), woods: woods.length ? T('woodsVia', { woods: woods.join(', ') }) : T('noWoods') });
    return btn('route', `${T(r)}<small>${info}</small>`, m.route === r ? 'on' : '', { r });
  };
  const decoy = btn('decoy', `${T('decoyShort')}<small>${T('decoyInfo')}</small>`, `decoy${m.decoy ? ' on' : ''}`);
  return `<div class="row routes">${option('fast')}${option('safe')}${decoy}</div>${m.decoy ? `<p class="hint">${T('decoyOn')}</p>` : ''}`;
}
/** Until a verb is chosen, the game suggests the likely one for the place. */
export function guessKind(s: Session, u: UnitBelief, target?: PlaceId): OrderKind {
  if (!target) return 'march';
  if (target === u.place) return 'hold';
  return s.view.sightings.some((x) => x.place === target) ? 'attack' : 'march';
}

const sourceName = (v: Belief, by: string): string => (by === 'eye' ? T('byEye') : by === 'captured' ? T('byCaptured') : officerName(v.units[by]!.officer));
function placePanel(s: Session, p: PlaceId): string {
  const v = s.view, seen = v.sightings.filter((x) => x.place === p), empty = v.empties[p], key = v.keys[p];
  const lines = seen.map((x) => T('placeEnemy', { number: fill(lookup(letters, `numbers/${x.type}`) as string, { men: x.men }), time: clock(x.asOf), by: sourceName(v, x.by) }));
  if (!seen.length) lines.push(empty ? T('placeEmpty', { time: clock(empty.asOf), by: sourceName(v, empty.by) }) : T('placeNothing', { place: placeName(p) }));
  if (key) lines.push(T('keyHeld', { holder: say(`gaps/${key.holder === 'blue' ? 'ours' : key.holder === 'red' ? 'theirs' : 'nobodys'}`), time: clock(key.asOf) }));
  return `<div class="who"><div><b>${upperFirst(placeName(p))}</b> <span>${say(`terrain/${PLACE[p]!.terrain}`)}${key ? `, ${T('keyPlace')}` : ''}</span></div>${closer()}</div>${lines.map((l) => `<p>${sentences(l)}</p>`).join('')}`;
}
function choosePanel(s: Session, p: PlaceId): string {
  const own = Object.values(s.view.units).filter((u) => u.place === p);
  return `<div class="who"><b>${T('choose')}</b>${closer()}</div><div class="stack">
    ${own.map((u) => btn('unit', `${officerName(u.officer)}, ${say(`types/${u.type}`)}`, '', { id: u.id })).join('')}
    ${s.view.hq === p ? btn('hq', T('hq')) : ''}${btn('info', T('thePlace', { place: placeName(p) }), '', { p })}</div>`;
}
function hqPanel(s: Session, place?: PlaceId): string {
  return `<div class="who"><div><b>${T('hq')}</b><p>${T('hqHere', { place: placeName(s.view.hq) })} ${T('hqMove')}</p></div>${closer()}</div>
    <div class="row main">${btn('hqGo', place ? T('hqGo', { place: placeName(place) }) : T('tapPlace'), 'primary', {}, !place || place === s.view.hq)}</div>`;
}

function letterCard(s: Session, id: string): string {
  const v = s.view, seed = s.battle.seed;
  const c = v.capturedOrders.find((x) => x.order.id === id);
  if (c) {
    const small = `${T('capturedBy', { officer: officerName(v.units[c.by]!.officer) })}, ${T('arrived', { time: clock(c.arrivedAt) })}`;
    return `<article class="letter captured"><h4>${T('capturedOrder', { regiment: regimentName(c.order.unit, c.unitType) })}</h4><p>${esc(quillOrderText(c.order, seed))}</p>
      <p class="sign">${lookup(letters, 'quillOrders/signature') as string}</p><small>${small}</small></article>`;
  }
  const l = v.letters.find((x) => x.letter.id === id);
  if (!l) return '';
  const type = v.units[l.letter.unit]?.type ?? l.unitType;
  const t = letterText(l.letter, NORMAL, seed, type);
  return `<article class="letter ${l.captured ? 'captured' : ''}">${l.captured ? `<h4>${T('capturedFrom')}</h4>` : ''}<h3>${esc(t.heading)}</h3><p>${esc(t.body)}</p>
    <p class="foot">${t.footer}</p><p class="sign">${t.signature}</p><small>${T('arrived', { time: clock(l.arrivedAt) })}</small></article>`;
}
function lettersPanel(s: Session, m: { ids: string[]; i: number }): string {
  const last = m.i >= m.ids.length - 1;
  return `${m.ids.length > 1 ? `<div class="count">${m.i + 1} / ${m.ids.length}</div>` : ''}${letterCard(s, m.ids[m.i]!)}<div class="row main">${btn('nextLetter', last ? T('done') : T('next'), 'primary')}</div>`;
}
function archive(s: Session, filter: string): string {
  const v = s.view;
  const all = [
    ...v.letters.map((l) => ({ id: l.letter.id, at: l.arrivedAt, from: l.captured ? 'captured' : l.letter.officer as string })),
    ...v.capturedOrders.map((c) => ({ id: c.order.id, at: c.arrivedAt, from: 'captured' })),
  ].filter((l) => filter === 'all' || l.from === filter).sort((a, b) => b.at - a.at);
  const tabs = ['all', ...Object.values(v.units).map((u) => u.officer), 'captured'];
  const name = (f: string): string => (f === 'all' ? T('all') : f === 'captured' ? T('captured') : officerName(f));
  return `<div class="overlay"><div class="who"><b>${T('archive')}</b>${closer()}</div>
    <div class="tabs">${tabs.map((f) => btn('filter', name(f), f === filter ? 'on' : '', { f })).join('')}</div>
    <div class="list">${all.length ? all.map((l) => letterCard(s, l.id)).join('') : `<p>${T('noLetters')}</p>`}</div></div>`;
}
