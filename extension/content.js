(() => {
  const MIN_WORDS = 45;
  const MAX_WORDS = 160;
  const MIN_BLOCK_WORDS = 5;
  const RESCAN_DELAY = 1500;
  const MIN_POST_WORDS = 25; // MiniLM was not reliable below this
  const CACHE_LIMIT = 1000;
  const SKIP =
    'script,style,noscript,template,code,pre,kbd,textarea,input,select,button,nav,svg,math,iframe,' +
    '[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="navigation"],[aria-hidden="true"]';

  const host = location.hostname;
  const onX = slopX.matches(host);
  let settings = { disabledHosts: [], passages: true, phrases: true, postModel: true };
  let results = new Map(); // text -> verdict, so that a rescan only sends new text
  let phraseCache = new Map();
  let report = null;
  let flaggedRanges = [];
  let timer;
  let running = false;
  let dirty = false;

  const enabled = () => !settings.disabledHosts.includes(host);
  const countWords = (text) => text.trim().split(/\s+/).filter(Boolean).length;

  // Runs of text that belong to the same block element, in page order.
  function collectBlocks(root) {
    const displays = new Map();
    const blockOf = (element) => {
      let e = element;
      while (e && e !== document.body) {
        if (!displays.has(e)) displays.set(e, getComputedStyle(e).display);
        const display = displays.get(e);
        if (!display.startsWith('inline') && display !== 'contents') return e;
        e = e.parentElement;
      }
      return document.body;
    };
    const blocks = [];
    let current;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
      node.nodeType === Node.ELEMENT_NODE && node.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    );
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.localName === 'br' && current) current.text += '\n';
        continue;
      }
      if (!node.data.trim() && !current) continue;
      const element = blockOf(node.parentElement);
      if (current?.element !== element) {
        if (!node.data.trim()) continue;
        current = { element, text: '', nodes: [] };
        blocks.push(current);
      }
      current.nodes.push({ node, start: current.text.length });
      current.text += node.data;
    }
    return blocks.filter(
      (b) =>
        countWords(b.text) >= MIN_BLOCK_WORDS &&
        b.element.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
    );
  }

  function toRange(block, start, end) {
    const locate = (offset, isEnd) => {
      const entry = block.nodes.findLast((n) => (isEnd ? n.start < offset : n.start <= offset)) ?? block.nodes[0];
      return [entry.node, Math.min(offset - entry.start, entry.node.data.length)];
    };
    const range = document.createRange();
    range.setStart(...locate(start, false));
    range.setEnd(...locate(end, true));
    return range;
  }

  // The scorer needs 45+ words and reads at most 160. Short neighbours under
  // the same parent are joined; different parents (say, two comments by
  // different people) never are. Long blocks are cut into windows.
  function buildPassages(blocks) {
    const passages = [];
    let pending = [];
    let words = 0;
    let tooShort = 0;
    const flush = () => {
      if (words >= MIN_WORDS) passages.push(pending);
      else if (words) tooShort++;
      pending = [];
      words = 0;
    };
    for (const block of blocks) {
      const tokens = [...block.text.matchAll(/\S+/g)];
      const sibling = pending.at(-1)?.block.element.parentElement === block.element.parentElement;
      if (pending.length && (!sibling || words + tokens.length > MAX_WORDS)) flush();
      let from = 0;
      while (tokens.length - from > MAX_WORDS) {
        // Do not leave a tail that is too short to score.
        const left = tokens.length - from - MAX_WORDS;
        const size = left < MIN_WORDS ? MAX_WORDS - (MIN_WORDS - left) : MAX_WORDS;
        const last = tokens[from + size - 1];
        passages.push([{ block, start: tokens[from].index, end: last.index + last[0].length }]);
        from += size;
      }
      const last = tokens.at(-1);
      pending.push({ block, start: tokens[from].index, end: last.index + last[0].length });
      words += tokens.length - from;
    }
    flush();
    return {
      tooShort,
      passages: passages.map((parts) => ({
        parts,
        text: parts.map((p) => p.block.text.slice(p.start, p.end)).join('\n'),
      })),
    };
  }

  function readPage() {
    const blocks = collectBlocks(document.body);
    return { blocks, truncated: 0, ...buildPassages(blocks) };
  }

  // On X every post stands alone, and only posts are read.
  function readX() {
    const { posts, isPrivate } = slopX.read();
    const page = { blocks: [], passages: [], tooShort: 0, truncated: 0, posts: posts.length, isPrivate };
    for (const { kind, body, block, lang, truncated } of posts) {
      if (body) {
        const blocks = collectBlocks(body);
        const { passages, tooShort } = buildPassages(blocks);
        page.blocks.push(...blocks);
        page.passages.push(...passages.map((p) => ({ ...p, kind })));
        page.tooShort += tooShort;
        continue;
      }
      page.blocks.push(block);
      const text = slopX.clean(block.text);
      if (truncated) page.truncated++;
      // Told apart first: Chinese or Japanese has no spaces to count words by.
      else if (!slopX.isForeign(lang) && countWords(text) < (settings.postModel ? MIN_POST_WORDS : MIN_WORDS)) page.tooShort++;
      else page.passages.push({ parts: [{ block, start: 0, end: block.text.length }], text, kind, lang, isPost: settings.postModel });
    }
    return page;
  }

  function clear() {
    for (const name of ['slop-passage', 'slop-phrase', 'slop-focus']) CSS.highlights.delete(name);
    flaggedRanges = [];
    report = null;
  }

  async function scan() {
    const page = onX ? readX() : readPage();
    const { blocks, passages } = page;
    const newBlocks = [...new Set(blocks.map((b) => b.text))].filter((t) => !phraseCache.has(t));
    const unseen = [...new Map(passages.map((p) => [p.text, p])).values()].filter((p) => !results.has(p.text));
    const newPosts = unseen.filter((p) => p.isPost).map(({ text, lang }) => ({ text, lang }));
    const newPassages = unseen.filter((p) => !p.isPost).map((p) => p.text);
    if (newBlocks.length || unseen.length) {
      const answer = await chrome.runtime.sendMessage({
        type: 'analyse',
        blocks: newBlocks,
        passages: newPassages,
        posts: newPosts,
      });
      if (!answer || answer.error) throw new Error(answer?.error ?? 'no answer');
      newBlocks.forEach((text, i) => phraseCache.set(text, answer.blocks[i]));
      newPassages.forEach((text, i) => results.set(text, answer.passages[i]));
      newPosts.forEach(({ text }, i) => results.set(text, answer.posts[i]));
    }
    // Forget text that has left the page, but not at once: feeds drop posts and
    // bring them back while scrolling.
    if (phraseCache.size > CACHE_LIMIT) phraseCache = new Map(blocks.map((b) => [b.text, phraseCache.get(b.text)]));
    if (results.size > CACHE_LIMIT) results = new Map(passages.map((p) => [p.text, results.get(p.text)]));
    if (!enabled()) return;
    draw(page);
  }

  function draw({ blocks, passages, tooShort, truncated, posts, isPrivate }) {
    const phraseRanges = [];
    const counts = new Map();
    for (const block of blocks) {
      for (const { start, end, phrase } of phraseCache.get(block.text)) {
        phraseRanges.push(toRange(block, start, end));
        counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
      }
    }
    const verdicts = passages.map((p) => ({ ...p, ...results.get(p.text) }));
    const scored = verdicts.filter((v) => v.status === 'scored');
    const flagged = scored.filter((v) => v.flagged);
    const skipped = verdicts.filter((v) => v.status === 'language');
    flaggedRanges = flagged.map((v) => v.parts.map((p) => toRange(p.block, p.start, p.end)));

    CSS.highlights.set('slop-passage', new Highlight(...(settings.passages ? flaggedRanges.flat() : [])));
    CSS.highlights.set('slop-phrase', new Highlight(...(settings.phrases ? phraseRanges : [])));
    report = {
      scored: scored.length,
      flagged: flagged.map((v) => ({ text: v.text.replace(/\s+/g, ' ').slice(0, 140), kind: v.kind })),
      truncated,
      x: onX ? { posts, isPrivate, postModel: settings.postModel } : null,
      minWords: onX && settings.postModel ? MIN_POST_WORDS : MIN_WORDS,
      tooShort: tooShort + verdicts.filter((v) => v.status === 'short').length,
      skipped: skipped.length,
      otherLanguages: [...new Set(skipped.map((v) => v.language))],
      phrases: [...counts].sort((a, b) => b[1] - a[1]),
    };
    chrome.runtime.sendMessage({ type: 'badge', count: flagged.length });
  }

  async function run() {
    if (!enabled()) return;
    if (running) {
      dirty = true;
      return;
    }
    running = true;
    try {
      await scan();
    } catch (error) {
      // After an extension update this copy is orphaned; the next page load gets the new one.
      if (!chrome.runtime?.id) observer.disconnect();
      else console.warn('Slop Detector:', error);
    } finally {
      running = false;
      if (dirty) {
        dirty = false;
        schedule();
      }
    }
  }

  // Not a debounce: a page that never stops changing must still be scanned.
  function schedule() {
    timer ??= setTimeout(() => {
      timer = undefined;
      if (document.hidden) dirty = true;
      else run();
    }, RESCAN_DELAY);
  }

  const observer = new MutationObserver(schedule);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && dirty) {
      dirty = false;
      schedule();
    }
  });

  function apply() {
    observer.disconnect();
    if (!enabled()) {
      clear();
      chrome.runtime.sendMessage({ type: 'badge', count: 0 });
      return Promise.resolve();
    }
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return run();
  }

  function focusPassage(index) {
    const ranges = flaggedRanges[index];
    if (!ranges) return;
    ranges[0].startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    CSS.highlights.set('slop-focus', new Highlight(...ranges));
    setTimeout(() => CSS.highlights.delete('slop-focus'), 2000);
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === 'report') respond({ host, onX, enabled: enabled(), report });
    if (message.type === 'focus') focusPassage(message.index);
  });
  chrome.storage.onChanged.addListener((changes) => {
    for (const [key, { newValue }] of Object.entries(changes)) if (key in settings) settings[key] = newValue;
    if ('postModel' in changes) results.clear(); // the other model's verdicts
    apply();
  });
  chrome.storage.sync.get(settings).then((stored) => {
    settings = stored;
    if (document.body) apply();
  });
})();
