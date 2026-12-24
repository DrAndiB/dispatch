// Words for the replay: gaps and causes.
import type { Recording } from '../engine/battle.ts';
import type { Balance } from '../engine/config.ts';
import type { Cause, Gap } from '../engine/replay.ts';
import { clock, fill, letters, lookup, officerName, placeName, say, sentences, topicLine, type Slots } from './render.ts';

export function gapText(g: Gap, r: Recording, b: Balance): string {
  const t = (tick: number): string => clock(tick, b);
  const officer = 'unit' in g ? officerName(r.units.find((u) => u.id === g.unit)!.officer) : '';
  const side = (s: 'blue' | 'red' | null): string => say(`gaps/${s === 'blue' ? 'ours' : s === 'red' ? 'theirs' : 'nobodys'}`);
  const base = { time: t(g.tick), officer };
  const p: Slots = 'place' in g ? { place: placeName(g.place) } : {};
  const text = ((): string => {
    switch (g.type) {
      case 'sentTooLate': return say('gaps/sentTooLate', { ...base, ...p, since: t(g.since) });
      case 'fledUnknown':
      case 'fledLate': {
        const u = r.beliefs.find((x) => x.now === g.tick)!.units[g.unit]!;
        return say(`gaps/${g.type}`, { ...base, place: placeName(u.place), state: say(`states/${u.state}`), since: t(g.since), heard: g.heard === undefined ? '' : t(g.heard) });
      }
      case 'fightHidden': return say('gaps/fightHidden', { ...base, ...p, minutes: g.minutes });
      case 'euphemism': return say('gaps/euphemism', { ...base, ...p, quote: topicLine(g.letter, b, r.seed) });
      case 'numbers': return say('gaps/numbers', { ...base, ...p, claimed: g.claimed, real: g.real, type: lookup(letters, `types/${g.unitType}`) as string });
      case 'keyUnknown': return say('gaps/keyUnknown', { ...base, ...p, believed: side(g.believed), real: side(g.real), since: t(g.since) });
      case 'orderCaught': return say('gaps/orderCaught', { ...base, ...p, read: g.readAt === undefined ? say('gaps/orderCaughtLost') : say('gaps/orderCaughtRead', { since: t(g.readAt) }) });
      case 'refused': return say('gaps/refused', base);
      case 'wentAlone': return say('gaps/wentAlone', { ...base, ...p, to: placeName(g.to), heard: g.heard === undefined ? say('gaps/heardNever') : say('gaps/heardAt', { time: t(g.heard) }) });
      case 'wrongPlace': return say('gaps/wrongPlace', { ...base, ...p, to: placeName(g.to) });
      case 'unseenEnemy': return say('gaps/unseenEnemy', { ...base, ...p, number: fill(lookup(letters, `numbers/${g.unitType}`) as string, { men: g.men }) });
    }
  })();
  return sentences(text);
}
const list = (xs: string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

export function causeText(c: Cause, r: Recording, b: Balance): string {
  const t = (tick: number): string => clock(tick, b);
  const turning = c.turning
    ? say('causes/keyTurn', { place: placeName(c.turning.place), time: t(c.turning.tick), heard: c.turning.heard === undefined ? say('causes/keyNever') : c.turning.heard - c.turning.tick >= 6 ? say('causes/keyHeard', { time: t(c.turning.heard) }) : '' })
    : '';
  return sentences(say(`causes/${c.id}`, {
    turning, time: t(c.tick), keys: list(c.keys.map(placeName)), place: placeName(c.hq),
    list: list(c.fled.map((f) => say('causes/fledItem', { officer: officerName(r.units.find((u) => u.id === f.unit)!.officer), place: placeName(f.place), time: t(f.tick) }))),
  }).trim());
}
