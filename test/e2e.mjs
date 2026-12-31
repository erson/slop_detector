// Loads the built extension in Chromium. Needs Playwright and `npm run build`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const read = (name) => readFileSync(new URL(`./fixtures/${name}.html`, import.meta.url));
const extension = fileURLToPath(new URL('../extension', import.meta.url));
const server = createServer((req, res) => res.setHeader('content-type', 'text/html').end(read(req.url === '/x' ? 'x-legacy' : 'page'))).listen(0);
const url = `http://localhost:${server.address().port}/`;
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  viewport: { width: 900, height: 1000 },
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  // Everything the site could see the extension do: requests, input, scrolling.
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.addInitScript(() => {
    window.seen = [];
    for (const type of ['scroll', 'click', 'mousemove', 'pointerdown', 'keydown', 'input', 'focusin']) {
      addEventListener(type, () => window.seen.push(type), true);
    }
  });
  await page.goto(url);
  const before = await page.evaluate(() => document.body.outerHTML);
  const report = () =>
    worker.evaluate(async (target) => {
      for (const tab of await chrome.tabs.query({})) {
        const state = await chrome.tabs.sendMessage(tab.id, { type: 'report' }).catch(() => null);
        if (state?.host === target) return { ...state, tabId: tab.id, badge: await chrome.action.getBadgeText({ tabId: tab.id }) };
      }
    }, 'localhost');
  const until = async (check) => {
    let state;
    for (let i = 0; i < 40; i++) {
      state = await report();
      if (state && check(state)) return state;
      await page.waitForTimeout(250);
    }
    assert.fail(`timed out: ${JSON.stringify(state)}`);
  };

  const first = await until((s) => s.report);
  assert.equal(first.report.scored, 2, 'AI and human articles are scored, Turkish is not');
  assert.equal(first.report.flagged.length, 1);
  assert.match(first.report.flagged[0].text, /rapidly evolving/);
  assert.deepEqual(first.report.otherLanguages, ['tr']);
  assert.equal(first.badge, '1');
  assert.ok(!first.report.phrases.some(([p]) => p.includes('finds you well')), 'editable text is skipped');
  assert.equal(await page.evaluate(() => document.body.outerHTML), before, 'the DOM is untouched');
  assert.deepEqual(requests.filter((r) => !r.endsWith('/favicon.ico')), [url], 'no requests to the site');
  assert.deepEqual(await page.evaluate(() => window.seen), [], 'no scrolling, clicking or typing');
  if (process.env.PROBE) console.log('page sees', await page.evaluate(() => ({
    highlights: [...CSS.highlights.keys()],
    ranges: [...(CSS.highlights.get('slop-phrase') ?? [])].length,
    chromeRuntime: typeof window.chrome?.runtime,
    sheets: document.styleSheets.length,
    style: getComputedStyle(document.querySelector('p'), '::highlight(slop-passage)').backgroundColor,
  })));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/page.png` });

  await page.evaluate(() => (document.querySelector('#late').innerHTML = '<p>We delve into the intricacies of innovation.</p>'));
  await until((s) => s.report.phrases.some(([p]) => p.startsWith('delve into')));

  const popup = await context.newPage();
  await popup.setViewportSize({ width: 340, height: 560 });
  // Opened as a tab, the popup would see itself as the active tab.
  await popup.addInitScript((id) => { chrome.tabs.query = async () => [{ id }]; }, first.tabId);
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await popup.getByText('AI üslubu taşıyan bölümler var').waitFor();
  if (process.env.SHOT) await popup.screenshot({ path: `${process.env.SHOT}/popup.png` });
  await popup.locator('[name=site]').uncheck();
  await popup.getByText('Bu sitede kapalı').waitFor();
  const off = await until((s) => !s.enabled);
  assert.equal(off.report, null);
  assert.equal(off.badge, '');
  await popup.locator('[name=site]').check();
  await until((s) => s.enabled && s.report?.flagged.length === 1);

  // Posts are separate people's words: never joined, and short ones are explained.
  await page.goto(`${url}x`);
  const feed = await until((s) => s.report);
  assert.equal(feed.report.scored, 0);
  assert.equal(feed.report.tooShort, 3);
  assert.ok(feed.report.phrases.length, 'clichés are still found in short posts');
  await popup.reload();
  await popup.getByText('Metinler değerlendirmek için kısa').waitFor();
  await popup.getByText('3 kısa metin 45 kelimeyi bulmadığı için').waitFor();
  if (process.env.SHOT) await popup.screenshot({ path: `${process.env.SHOT}/popup-x.png` });
  await page.evaluate(() => add(long));
  await until((s) => s.report.flagged.length === 1);
  console.log('e2e ok');
} finally {
  await context.close();
  server.close();
}
