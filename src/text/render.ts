// Turns the structured content of a letter into words. The engine knows nothing about this file,
// and all wording comes from the JSON files.
import lettersJson from './letters.en.json' with { type: 'json' };
import uiJson from './ui.en.json' with { type: 'json' };
import { MINUTES_PER_TICK, type Balance, type UnitType } from '../engine/config.ts';
import { hash } from '../engine/rng.ts';
import type { Letter, Order } from '../engine/types.ts';

export type Tree = { [k: string]: string | string[] | Tree };
export const letters = lettersJson as unknown as Tree;
export const ui = uiJson as unknown as Tree;

export function lookup(tree: Tree, path: string): string | string[] | undefined {
  let t: string | string[] | Tree | undefined = tree;
  for (const k of path.split('/')) {
    if (t === undefined || typeof t === 'string' || Array.isArray(t)) return undefined;
    t = t[k];
  }
  return typeof t === 'string' || Array.isArray(t) ? t : undefined;
}
export type Slots = Record<string, string | number>;
export const fill = (text: string, slots: Slots = {}): string => text.replace(/\{(\w+)\}/g, (all, k: string) => (k in slots ? String(slots[k]) : all));
const upperFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** Capital letter at the start of each sentence, because place names may begin with "the". */
const sentences = (s: string): string => upperFirst(s).replace(/([.!?]\s+)([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

export function say(path: string, slots?: Slots): string {
  const t = lookup(ui, path);
  if (typeof t !== 'string') throw new Error(`no text ${path}`);
  return fill(t, slots);
}
export const placeName = (p: string): string => say(`places/${p}`);
export const officerName = (o: string): string => say(`officers/${o}`);
export const clock = (tick: number, b: Balance): string => {
  const m = b.dayStart + tick * MINUTES_PER_TICK;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const daypart = (tick: number, b: Balance): string => {
  const h = (b.dayStart + tick * MINUTES_PER_TICK) / 60;
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
};
export const regimentName = (unit: string, type: UnitType): string =>
  say(`regiment/${type}`, { n: (lookup(ui, 'ordinals') as string[])[Number(unit.slice(1)) - 1]! });

/** Walks through the variants in an order that depends on the battle, so none returns before all were used. */
function variant(path: string, seed: string, nth: number): string | undefined {
  const list = lookup(letters, path);
  if (list === undefined) return undefined;
  if (typeof list === 'string') return list;
  if (!list.length) return undefined;
  return list[(hash(seed + path) + nth) % list.length];
}
export interface LetterText {
  heading: string;
  body: string;
  footer: string;
  signature: string;
}
export function letterText(l: Letter, b: Balance, seed: string, type?: UnitType): LetterText {
  const o = `officers/${l.officer}`;
  const c = l.claims;
  const t = (path: string): string => lookup(letters, path) as string;
  const number = (e: { type: string; men: number }): string => fill(t(`numbers/${e.type}`), { men: e.men });
  const place = c.place ? placeName(c.place) : '';
  const slots: Slots = { place, daypart: daypart(l.observedAt, b) };
  const lines: string[] = [];
  const say2 = (topic: string, extra: Slots = {}, nth = l.nth): void => {
    const v = variant(`${o}/${topic}`, seed, nth);
    if (v !== undefined) lines.push(fill(v, { ...slots, ...extra }));
  };
  if (l.reply) say2(l.reply.answer);
  if (l.noAddress) say2('noAddress');
  // without an address the wording must not give the place away
  const topic = variant(`${o}/${l.topic}`, seed, l.nth);
  if (topic !== undefined && !(l.noAddress && topic.includes('{place}'))) say2(l.topic);
  c.enemies.forEach((e, i) => {
    const s = { number: number(e), place: placeName(e.place) };
    if (i === 0) say2('enemy', s);
    else lines.push(fill(t('alsoEnemy'), s));
  });
  const elsewhere = c.fought.filter((p) => p !== c.place);
  if (elsewhere.length) lines.push(fill(t('fought'), { places: elsewhere.map(placeName).join(' and ') }));
  if (c.enemyHq) lines.push(fill(t('enemyHq'), { place: placeName(c.enemyHq) }));
  for (const r of c.routed ?? []) lines.push(fill(t('routed'), { type: t(`types/${r.type}`) }));
  if (c.unseen.length && (l.topic === 'quiet' || l.topic === 'sighting' || l.topic === 'arrived'))
    say2('unseen', { places: c.unseen.map(placeName).join(' or ') });
  return {
    heading: l.noAddress ? fill(t('headingNoAddress'), { time: clock(l.observedAt, b) }) : fill(t('heading'), { place: upperFirst(place), time: clock(l.observedAt, b) }),
    body: lines.map(sentences).join(' '),
    footer: c.men === undefined ? t('presentUnknown') : fill(t('present'), { men: c.men }),
    signature: l.officer === 'plain' && type ? regimentName(l.unit, type) : fill(t(`${o}/signature`)),
  };
}
/** The sentence that carries the clue, for the replay. */
export function topicLine(l: Letter, b: Balance, seed: string): string {
  const v = variant(`officers/${l.officer}/${l.topic}`, seed, l.nth) ?? '';
  return sentences(fill(v, { place: l.claims.place ? placeName(l.claims.place) : '', daypart: daypart(l.observedAt, b) }));
}
export function quillOrderText(o: Order, seed: string): string {
  return sentences(fill(variant(`quillOrders/${o.kind}`, seed, hash(o.id) % 7) ?? '', { place: placeName(o.target) }));
}
export { sentences, upperFirst };
