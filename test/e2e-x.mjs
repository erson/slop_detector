// Serves imitation X pages under https://x.com. Nothing reaches the real site.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const read = (name) => readFileSync(new URL(`./fixtures/${name}.html`, import.meta.url), 'utf8');
const extension = fileURLToPath(new URL('../extension', import.meta.url));
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  viewport: { width: 700, height: 1250 },
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});

try {
  const requests = [];
  await context.route(/^https?:/, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname !== '/favicon.ico') requests.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: read(pathname === '/legacy' ? 'x-legacy' : 'x') });
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.seen = [];
    for (const type of ['scroll', 'click', 'pointerdown', 'keydown', 'focusin']) addEventListener(type, () => window.seen.push(type), true);
  });
  let tabId;
  const until = async (check) => {
    let state;
    for (let i = 0; i < 80; i++) {
      state = await worker.evaluate(async () => {
        for (const tab of await chrome.tabs.query({})) {
          const found = await chrome.tabs.sendMessage(tab.id, { type: 'report' }).catch(() => null);
          if (found?.host === 'x.com') return { ...found, tabId: tab.id };
        }
      });
      tabId = state?.tabId ?? tabId;
      if (state?.report && check(state.report)) return state.report;
      await page.waitForTimeout(250);
    }
    assert.fail(`timed out: ${JSON.stringify(state)}`);
  };
  const open = async (path) => {
    await page.goto(`https://x.com${path}`);
    return until(() => true);
  };

  await page.goto('https://x.com/home');
  const before = await page.evaluate(() => document.body.outerHTML);
  const started = Date.now();
  const home = await until(() => true);
  if (process.env.SHOT) console.log('first scan', Date.now() - started, 'ms');
  assert.deepEqual(home.flagged.map((f) => f.kind), ['post', 'quote']);
  assert.ok(!home.flagged[0].text.includes('t.co'), 'links and names are not scored');
  assert.equal(home.scored, 3);
  assert.equal(home.truncated, 2, 'a cut post and an article card');
  assert.deepEqual(home.otherLanguages, ['zh']);
  assert.equal(home.tooShort, 1);
  assert.ok(home.phrases.some(([p]) => p === 'let that sink in'), 'a post without lang is read');
  assert.ok(!home.phrases.some(([p]) => p.includes('finds you well')), 'the sidebar is not read');
  assert.equal(await page.evaluate(() => document.body.outerHTML), before, 'the DOM is untouched');
  assert.deepEqual(await page.evaluate(() => window.seen), [], 'no scrolling or clicking');
  assert.deepEqual(requests, ['https://x.com/home'], 'no requests to the site');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/x.png` });

  const popup = await context.newPage();
  await popup.setViewportSize({ width: 340, height: 760 });
  await popup.addInitScript((id) => { chrome.tabs.query = async () => [{ id }]; }, tabId);
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await popup.getByText('AI üslubu taşıyan gönderiler var').waitFor();
  await popup.getByText('AI yazılarının çoğunu kaçırır').waitFor();
  await popup.getByText('2 uzun metnin yalnızca başı yüklü').waitFor();
  if (process.env.SHOT) await popup.screenshot({ path: `${process.env.SHOT}/popup-x.png` });

  // The reader presses "Show more": the full text is now judged.
  await page.evaluate(() => document.querySelectorAll('main button').forEach((b) => b.remove()));
  await until((r) => r.flagged.length === 3 && r.truncated === 1);

  await popup.locator('[name=postModel]').uncheck();
  await until((r) => !r.x.postModel && r.minWords === 45 && !r.flagged.length);
  await popup.locator('[name=postModel]').check();
  await until((r) => r.flagged.length === 3);

  const thread = await open('/USER/status/1');
  assert.deepEqual(thread.flagged.map((f) => f.kind), ['comment']);
  const article = await open('/USER/status/2');
  assert.deepEqual(article.flagged.map((f) => f.kind), ['article']);
  assert.ok(!article.flagged[0].text.includes('color:red'));
  const legacy = await open('/legacy');
  assert.equal(legacy.x.posts, 3);
  const messages = await open('/messages/1');
  assert.ok(messages.x.isPrivate && !messages.phrases.length && !messages.scored);
  assert.equal((await open('/explore')).x.posts, 0);
  await popup.reload();
  await popup.getByText('Gönderi bulunamadı').waitFor();
  console.log('e2e-x ok');
} finally {
  await context.close();
}
