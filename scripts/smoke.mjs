// Opens the single-file build in a real browser, visits every page, changes something, reloads, and downloads a full package.
// Usage: node scripts/smoke.mjs [msedge|chrome|path to a browser]
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const want = process.argv[2] ?? 'msedge', file = resolve('dist-single/index.html'), url = pathToFileURL(file).href, bad = [];
if (!existsSync(file)) { console.error('Run "npm run build:single" first.'); process.exit(1); }
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
const browser = await chromium.launch(existsSync(want) ? { executablePath: want, args } : { channel: want, args });
const page = await (await browser.newContext({ viewport: { width: 1360, height: 850 }, acceptDownloads: true })).newPage();
page.on('pageerror', e => bad.push(`page error: ${e.message}`)); page.on('console', m => { if (m.type() === 'error') bad.push(`console: ${m.text()}`); });
await page.goto(url); await page.waitForSelector('.tabs a');
const tabs = await page.$$eval('.tabs a', a => a.map(x => x.getAttribute('href')));
for (const t of tabs) { await page.click(`.tabs a[href="${t}"]`); await page.waitForTimeout(t === '#model' ? 3000 : 400); const text = await page.innerText('main'); if (/could not be drawn/.test(text)) bad.push(`${t} was not drawn`); if (t === '#model' && !(await page.$('canvas'))) bad.push('no 3D canvas'); console.log('ok  page', t); }
// A change must survive closing and opening the page
await page.click('.tabs a[href="#basis"]'); const name = page.getByLabel('Project name'); await name.fill('Smoke test'); await name.press('Enter'); await page.waitForTimeout(700); await page.reload(); await page.waitForSelector('.proj b'); if ((await page.innerText('.proj b')) !== 'Smoke test') bad.push('the change was lost on reload'); else console.log('ok  saved in the browser');
await page.getByRole('button', { name: 'Project', exact: true }).click(); await page.getByRole('button', { name: /tank farm/ }).first().click(); await page.waitForTimeout(800); if (!/tank farm/.test(await page.innerText('.proj b'))) bad.push('the tank farm project did not open'); else console.log('ok  second project opened from the list');
await page.click('.tabs a[href="#iso"]'); await page.selectOption('select[aria-label="Isometric"]', 'L8'); await page.getByRole('button', { name: 'Edit isometric' }).click(); const len = page.getByLabel('Piece 4 length'), was = Number(await len.inputValue()); await len.fill(String(was + 500)); await len.press('Enter'); await page.waitForTimeout(500); if (Number(await len.inputValue()) !== was + 500) bad.push('the pipe length did not change'); else console.log('ok  isometric edited by hand');
// Drag a tank in the 3D model; the plot plan must show the new place, and undo must bring the old one back
await page.click('.tabs a[href="#pfd"]'); await page.locator('.hiteq').nth(8).dispatchEvent('click'); const tag = await page.innerText('.inspector h2'); await page.click('.tabs a[href="#model"]'); await page.waitForSelector('canvas'); await page.waitForTimeout(3000); await page.getByRole('button', { name: 'Zoom to item' }).click(); await page.waitForTimeout(1500);
const at = async () => [await page.getByLabel(/^East/).inputValue(), await page.getByLabel(/^North/).inputValue()].join(), before = await at(), cv = await page.locator('.canvas3d canvas').boundingBox(), [cx, cy] = [cv.x + cv.width / 2, cv.y + cv.height / 2]; await page.mouse.move(cx, cy); await page.mouse.down(); for (let i = 1; i <= 6; i++) { await page.mouse.move(cx + i * 12, cy + i * 5); await page.waitForTimeout(60); } await page.mouse.up(); await page.waitForSelector('.changed', { timeout: 60000 }).catch(() => {}); const after = await at();
if (after === before) bad.push(`${tag} did not move in 3D`); else { await page.getByRole('button', { name: 'What changed' }).click(); await page.waitForSelector('.changed.open', { timeout: 120000 }); const n = await page.innerText('.changed .row + p'); await page.getByRole('button', { name: 'Undo' }).last().click(); await page.waitForTimeout(2500); if (await at() !== before) bad.push('undo did not bring the item back'); else console.log(`ok  ${tag} dragged in 3D from ${before} to ${after}, ${n}`); }
await page.getByRole('button', { name: 'Project', exact: true }).click(); const wait = page.waitForEvent('download', { timeout: 180000 }); await page.getByRole('button', { name: /^Download all/ }).click(); const d = await wait, zip = join(tmpdir(), 'plantforge-smoke.zip'); await d.saveAs(zip); const b = readFileSync(zip); if (b.length < 1e5 || b.toString('latin1', 0, 2) !== 'PK') bad.push('the package is not a zip'); else console.log(`ok  package ${d.suggestedFilename()}, ${Math.round(b.length / 1024)} kB`);
await page.getByRole('button', { name: 'Project', exact: true }).click(); await page.getByRole('button', { name: /^Smoke test/ }).click(); await page.waitForTimeout(500); if ((await page.innerText('.proj b')) !== 'Smoke test') bad.push('the first project was lost'); else console.log('ok  first project still there');
console.log(`${browser.browserType().name()} ${browser.version()} on ${process.platform}`); await browser.close();
if (bad.length) { console.error(bad.join('\n')); process.exit(1); } console.log('All good.');
