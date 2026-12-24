// Plays the guided first battle by tapping only what is highlighted: node tools/play-lesson.ts [url] [run name]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/', dir = `out/${process.argv[3] ?? 'lesson'}`;
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const problems: string[] = [];
page.on('pageerror', (e) => problems.push(`error: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
const text = (): Promise<string> => page.locator('.coach p').innerText();

await page.goto(url);
await page.screenshot({ path: `${dir}/00-home.png` });
await page.locator('[data-do="guide"]').tap();
let words = 0, steps = 0;
for (; steps < 60; steps++) {
  await page.waitForFunction(() => !document.querySelector('.panel.waiting'), undefined, { timeout: 60000 });
  await page.waitForTimeout(350);
  const said = await text();
  words += said.split(/\s+/).length;
  const bad = await page.evaluate(() => {
    const out: string[] = [], box = document.querySelector('.coach')!.getBoundingClientRect();
    if (box.bottom > innerHeight + 1) out.push('the adjutant is below the edge');
    const map = document.querySelector('.mapbox')?.getBoundingClientRect();
    if (map && map.height < 240) out.push(`map only ${Math.round(map.height)} px high`);
    for (const e of document.querySelectorAll('.tapme')) {
      const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      if (y > innerHeight || y < 0) out.push('the thing to tap is off the screen');
      else if (!document.elementFromPoint(x, y)?.closest('.tapme')) out.push('something covers the thing to tap');
    }
    return out;
  });
  problems.push(...bad.map((b) => `step ${steps + 1}: ${b}`));
  await page.screenshot({ path: `${dir}/${String(steps + 1).padStart(2, '0')}.png` });
  console.log(`${String(steps + 1).padStart(2)}. ${said}`);
  if (steps === 13) {
    // a wrong tap does nothing, and closing the app keeps the place
    await page.locator('circle[data-place="abbey"]').tap();
    if ((await text()) !== said) problems.push('a wrong tap moved the lesson on');
    await page.reload();
    await page.locator('[data-do="guide"]').tap();
    if ((await text()) !== said) problems.push('the lesson lost its place after a reload');
  }
  if (await page.locator('.coach [data-do="new"]').count()) break;
  const next = page.locator('.coach [data-do="coach"]');
  if (await next.count()) await next.tap();
  else if (await page.locator('.tapme').count()) await page.locator('.tapme').first().tap();
  else { problems.push(`step ${steps + 1}: nothing to tap`); break; }
}
await page.waitForTimeout(700);
await page.screenshot({ path: `${dir}/90-end.png` });
await page.locator('.coach [data-do="new"]').tap();
await page.waitForTimeout(300);
await page.screenshot({ path: `${dir}/91-real-battle.png` });
if (await page.locator('.guided').count()) problems.push('the lesson is still on in the real battle');
await page.goto(url);
await page.screenshot({ path: `${dir}/92-home-after.png` });
console.log(`\n${steps + 1} steps, ${words} words`);
console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'no problems found');
await browser.close();
