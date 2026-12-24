// Plays one full battle through the real interface at phone size, by tapping, and takes screenshots.
// npm run play -- [url] [seed-independent run name]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const url = process.argv[2] ?? 'http://localhost:4173/';
const dir = `out/${process.argv[3] ?? 'shots'}`;
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page: Page = await context.newPage();
const problems: string[] = [];
page.on('pageerror', (e) => problems.push(`error: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
let shots = 0;
const shot = async (name: string): Promise<void> => { await page.screenshot({ path: `${dir}/${String(++shots).padStart(2, '0')}-${name}.png` }); };
const has = (sel: string): Promise<boolean> => page.locator(sel).first().isVisible();
const tap = (sel: string): Promise<void> => page.locator(sel).first().tap({ timeout: 5000 });
const place = (p: string): Promise<void> => page.locator(`circle[data-place="${p}"]`).tap({ timeout: 5000 });
const audit = async (where: string): Promise<void> => {
  // nothing may stick out sideways, and buttons must be large enough for a thumb
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth} px wide`);
    for (const b of document.querySelectorAll('button')) {
      const r = b.getBoundingClientRect();
      if (r.width && (r.height < 40 || r.width < 40)) out.push(`small button "${b.textContent}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (r.right > innerWidth + 1 || r.left < -1) out.push(`button outside: "${b.textContent}"`);
    }
    for (const b of document.querySelectorAll('.row.main button')) if (!b.closest('.replay') && b.getBoundingClientRect().bottom > innerHeight + 1) out.push(`main button below the edge: "${b.textContent}"`);
    for (const c of document.querySelectorAll('.riders span')) if (c.getBoundingClientRect().right > innerWidth) out.push('a rider is off the screen');
    const map = document.querySelector('.mapbox')?.getBoundingClientRect();
    if (map && map.height < 300) out.push(`map only ${Math.round(map.height)} px high`);
    return out;
  });
  for (const b of bad) problems.push(`${where}: ${b}`);
};
const tips: string[] = [];
/** Tips appear once, when they matter. */
async function readTips(): Promise<void> {
  while (await has('.coach [data-do="tip"]')) {
    const tip = (await page.locator('.coach [data-do="tip"]').getAttribute('data-tip'))!;
    if (tips.includes(tip)) { problems.push(`tip shown twice: ${tip}`); return; }
    tips.push(tip);
    await shot(`tip-${tip}`);
    await tap('.coach [data-do="tip"]');
  }
}
async function readLetters(name?: string): Promise<number> {
  let n = 0;
  while (await has('[data-do="nextLetter"]')) {
    await readTips();
    if (name && n === 0) { await shot(name); await audit(name); }
    await tap('[data-do="nextLetter"]');
    n++;
  }
  return n;
}
/** Waits until time has passed: the panel is usable again or the replay is shown. */
async function settle(): Promise<void> {
  await page.waitForFunction(() => !document.querySelector('.panel.waiting') && !!document.querySelector('.panel, .replay'), undefined, { timeout: 60000 });
}
async function orderFor(officer: string, target: string, opts: { cond?: boolean; shotName?: string } = {}): Promise<boolean> {
  const unit = await page.evaluate((o) => {
    const g = [...document.querySelectorAll('.piece.blue')].find((x) => x.querySelector('.label')?.textContent === o && !x.classList.contains('fled'));
    if (!g) return null;
    const r = g.querySelector('rect')!.getBoundingClientRect();
    const spots = [...document.querySelectorAll('circle[data-place]')].map((c) => { const q = c.getBoundingClientRect(); return { p: c.getAttribute('data-place')!, d: Math.hypot(q.x + q.width / 2 - r.x - r.width / 2, q.y + q.height / 2 - r.y - r.height / 2) }; });
    return spots.sort((a, b) => a.d - b.d)[0]!.p;
  }, officer);
  if (!unit) return false;
  await place(unit);
  if (await has('[data-do="unit"]')) await page.locator('[data-do="unit"]', { hasText: officer }).first().tap();
  if (!(await has('[data-do="give"]'))) { if (await has('[data-do="cancel"]')) await tap('[data-do="cancel"]'); return false; }
  await place(target);
  await readTips();
  if (opts.cond) {
    await tap('[data-do="cond"][data-c="attacked"]');
    await place('tollhouse');
  }
  if (opts.shotName) { await shot(opts.shotName); await audit(opts.shotName); }
  const ok = await page.locator('[data-do="give"]').isEnabled();
  await tap(ok ? '[data-do="give"]' : '[data-do="cancel"]');
  return ok;
}

await page.goto(url);
await shot('home');
await audit('home');
await tap('[data-do="new"]');
const dawn = await readLetters('dawn-letter');
await shot('dawn');
await audit('dawn');
await orderFor('Lindqvist', 'mill', { cond: true, shotName: 'order' });
await orderFor('Trautz', 'bridge');
await orderFor('Orlando', 'bridge');
await orderFor('Pell', 'mill');
await shot('dawn-orders');
await audit('dawn orders');
await tap('[data-do="go"]');
await page.waitForTimeout(600);
await shot('time-passes');
await settle();

let turns = 1, letters = dawn, orders = 4, reloaded = false;
while (!(await has('.replay'))) {
  letters += await readLetters(turns === 3 ? 'letter' : undefined);
  if (await has('.replay')) break;
  await readTips();
  if (turns === 3) { await shot('midday'); await audit('midday'); }
  if (turns === 4) {
    // an interrupted order must survive closing the app
    await place('ridge');
    const before = await page.locator('.panel').innerText();
    await page.reload();
    await tap('[data-do="continue"]');
    reloaded = (await page.locator('.panel').innerText()) === before;
    if (!reloaded) problems.push('the battle was not the same after reloading');
    if (await has('[data-do="cancel"]')) await tap('[data-do="cancel"]');
    await tap('[data-do="archive"]');
    await readLetters();
    if (!(await has('.overlay'))) await tap('[data-do="archive"]');
    await shot('archive');
    await audit('archive');
    await tap('[data-do="cancel"]');
  }
  if (turns % 3 === 0) for (const o of ['Wren', 'Orlando', 'Pell']) {
    const ok = await orderFor(o, turns % 2 ? 'bridge' : 'mill', { cond: turns === 6 && o === 'Wren', ...(turns === 6 && o === 'Wren' ? { shotName: 'order-by-rider' } : {}) });
    if (ok) orders++;
  }
  if (turns === 6) { await shot('riders-ready'); await audit('riders ready'); }
  if (turns === 7) { await tap('[data-do="hq"]'); await readTips(); await place('tollhouse'); await shot('headquarters'); await tap('[data-do="hqGo"]'); }
  await tap(turns % 4 === 3 && (await has('[data-do="wait"]')) ? '[data-do="wait"]' : '[data-do="go"]');
  await settle();
  turns++;
  if (turns > 25) { problems.push('the battle does not end'); break; }
}
await page.waitForTimeout(200);
await shot('result');
await audit('result');
if (await has('.gap')) { await tap('.gap'); await page.waitForTimeout(700); await shot('replay-gap'); }
await page.locator('#slider').evaluate((el: HTMLInputElement) => { el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await tap('[data-do="play"]');
await page.waitForTimeout(2600);
const moved = Number(await page.locator('#slider').inputValue());
if (moved < 1) problems.push('the replay does not play');
const full = await page.locator('.replay').innerText();
await tap('[data-do="home"]');
await shot('home-after');
if (!(await has('[data-do="lastReplay"]'))) problems.push('no replay of the last battle on the start page');
console.log(`rounds of tapping ${turns}, letters read ${letters}, orders given ${orders}, continued after reload: ${reloaded}, tips: ${tips.join(', ')}`);
console.log(full.split('\n').filter((l) => l.trim()).slice(0, 12).join('\n'));
console.log(problems.length ? `PROBLEMS\n${[...new Set(problems)].join('\n')}` : 'no problems found');
await browser.close();
process.exit(problems.length ? 1 : 0);
