// Plays a battle in the terminal with exactly what the player may know: node tools/play-text.ts <seed> <file with orders>
// The file has one line per turn. Orders are separated by ";", an empty line lets half an hour pass:
//   trautz attack bridge; pell hold mill if attacked withdraw tollhouse; wren march ford safe; lindqvist attack abbey decoy; hq tollhouse
import { readFileSync } from 'node:fs';
import { Battle } from '../src/engine/battle.ts';
import { NORMAL } from '../src/engine/config.ts';
import { quill } from '../src/engine/quill.ts';
import { topGaps } from '../src/engine/replay.ts';
import type { Command, Order, OrderKind } from '../src/engine/types.ts';
import { clock, letterText, quillOrderText } from '../src/text/render.ts';

const [seed, file] = process.argv.slice(2);
if (!seed || !file) throw new Error('usage: node tools/play-text.ts <seed> <file with orders>');
const lines = readFileSync(file, 'utf8').replace(/\r/g, '').replace(/\n$/, '').split('\n');
const b = new Battle(seed, quill, NORMAL);
const time = (t: number): string => clock(t, NORMAL);

function parse(line: string): Command {
  const cmd: Command = { orders: [] }, v = b.view;
  for (const part of line.split(';').map((s) => s.trim()).filter(Boolean)) {
    const w = part.split(/\s+/);
    if (w[0] === 'hq') { cmd.moveHq = w[1]!; continue; }
    const unit = Object.values(v.units).find((u) => u.officer === w[0]);
    if (!unit) throw new Error(`no such officer: ${part}`);
    const order: Order = { id: `blue-${v.now}-${cmd.orders.length}-${unit.id}`, unit: unit.id, kind: w[1] as OrderKind, target: w[2]! };
    const i = w.indexOf('if');
    if (i > 0) {
      const attacked = w[i + 1] === 'attacked';
      const rest = w.slice(attacked ? i + 2 : i + 3);
      order.condition = { when: attacked ? { type: 'attacked' } : { type: 'enemyAt', place: w[i + 2]! }, then: { kind: rest[0] as OrderKind, target: rest[1]! } };
    }
    if (w.includes('decoy')) order.decoy = true;
    cmd.orders.push({ order, route: w.includes('safe') ? 'safe' : 'fast' });
  }
  return cmd;
}
function show(since: number): void {
  const v = b.view;
  console.log(`\n===== ${time(v.now)}  headquarters: ${v.hq}${v.hqThreatened ? '  THREATENED' : ''}  riders at home: ${v.riders.filter((r) => !r.out).length}`);
  for (const l of v.letters.filter((x) => x.arrivedAt > since)) {
    const type = v.units[l.letter.unit]?.type ?? l.unitType;
    const t = letterText(l.letter, NORMAL, b.seed, type);
    console.log(`  [${l.captured ? 'CAPTURED ' : ''}arrived ${time(l.arrivedAt)}] ${t.heading}: ${t.body} ${t.footer} -- ${t.signature}`);
  }
  for (const c of v.capturedOrders.filter((x) => x.arrivedAt > since)) console.log(`  [CAPTURED ORDER] to ${c.unitType}: ${quillOrderText(c.order, b.seed)}`);
  const guns = [...new Set(v.guns.filter((g) => g.tick > since).map((g) => g.dir))];
  if (guns.length) console.log(`  guns: ${guns.join(', ')}`);
  console.log(`  own: ${Object.values(v.units).map((u) => `${u.officer} (${u.type} ${u.menAtDawn}) ${u.place} ${u.state} @${time(u.asOf)}`).join(' | ')}`);
  console.log(`  enemy: ${v.sightings.map((s) => `${s.men} ${s.type} ${s.place} @${time(s.asOf)}`).join(' | ') || 'nothing known'}`);
  console.log(`  keys: ${Object.entries(v.keys).map(([k, x]) => `${k} ${x.holder ?? 'nobody'}`).join(', ')}`);
}

const from = Number(process.env['FROM'] ?? 0); // turns before this one are not printed again
if (from === 0) show(-1);
for (const [i, line] of (lines.length === 1 && !lines[0] && process.env['DAWN'] ? [] : lines).entries()) {
  if (b.over) break;
  const before = b.view.now;
  b.advance(parse(line));
  if (i + 1 > from) show(before);
}
if (b.over) {
  const r = b.recording();
  console.log(`\n${r.outcome.toUpperCase()} (${r.reason}) after ${r.commands.length} turns`);
  for (const g of topGaps(r)) console.log('  ', JSON.stringify(g));
}
