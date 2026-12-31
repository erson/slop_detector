// Reads the posts that X has already put on the page. It never scrolls, clicks,
// opens pages or requests anything; posts that are not loaded are not seen.
globalThis.slopX = (() => {
  // Rows that hold suggestions or buttons instead of posts.
  const SKIP_ROWS = 'li[data-key^="who-to-follow-"], li[data-key^="cursor-"]';
  // Private or account pages. Nothing is read there.
  const PRIVATE_PATHS = /^\/(messages|i\/chat|settings|notifications)(\/|$)/;

  const matches = (hostname) => /(^|\.)(x|twitter)\.com$/.test(hostname);

  // What the model gets: links and @names say nothing about style.
  const clean = (text) =>
    text.replace(/(?:https?:\/\/|pic\.twitter\.com\/|t\.co\/)\S+|@\w+/g, ' ').replace(/\s+/g, ' ').trim();

  // X's own label. It uses codes like "zxx" and "qme" for posts without a language.
  const isForeign = (lang) => Boolean(lang) && !/^(en|und|art|zxx|q[a-z]{2})\b/.test(lang);

  function textBlock(element, roots) {
    const block = { element, text: '', nodes: [] };
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        block.nodes.push({ node: walker.currentNode, start: block.text.length });
        block.text += walker.currentNode.data;
      }
    }
    return block;
  }

  function kindOf(box, isQuote) {
    if (isQuote) return 'quote';
    return box.closest('li[data-key^="conversationthread-"]') ? 'comment' : 'post';
  }

  // The layout seen on x.com in December 2026.
  function readBox(box) {
    const own = (e) => e.closest('[data-navigation-stop]') === box;
    const kind = kindOf(box, box.matches('[data-slot="embedded-tweet-frame"]'));

    const body = [...box.querySelectorAll('[data-article-body-html]')].find(own);
    if (body) return { kind: 'article', body };

    const divs = [...box.querySelectorAll('div[dir="auto"]')].filter((e) => {
      const section = e.closest('section');
      return own(e) && !e.closest('a') && !(section && box.contains(section));
    });
    const texts = divs.filter((e) => e.querySelector(':scope > span'));
    const element = texts.find((e) => e.lang) ?? texts[0];
    if (element) {
      return {
        kind,
        block: textBlock(element, element.querySelectorAll(':scope > span')),
        lang: element.lang,
        truncated: Boolean(element.querySelector(':scope > button')),
      };
    }
    // An article's card: a title and the first lines of a text that is elsewhere.
    const card = divs.filter((e) => !e.closest('[data-anchor-to-hovered-child]'));
    const preview = card.sort((a, b) => b.textContent.length - a.textContent.length)[0];
    if (card.length >= 2 && clean(preview.textContent).split(' ').length >= 10) {
      return { kind: 'article', block: textBlock(preview, [preview]), lang: '', truncated: true };
    }
    return null; // only media
  }

  // The older layout, still possible for some accounts.
  function readLegacy(element) {
    const post = element.closest('article');
    const isQuote = Boolean(element.closest('[role="link"]'));
    return {
      kind: kindOf(element, isQuote),
      block: textBlock(element, [element]),
      lang: element.lang,
      truncated: !isQuote && Boolean(post?.querySelector('[data-testid="tweet-text-show-more-link"]')),
    };
  }

  function read() {
    if (PRIVATE_PATHS.test(location.pathname)) return { posts: [], isPrivate: true };
    const main = document.querySelector('main');
    if (!main) return { posts: [], isPrivate: false };
    const boxes = [...main.querySelectorAll('[data-navigation-stop]')].filter((b) => b.querySelector('article'));
    const found = boxes.length
      ? boxes.filter((b) => !b.closest(SKIP_ROWS)).map(readBox)
      : [...main.querySelectorAll('[data-testid="tweetText"]')].map(readLegacy);
    return { posts: found.filter((p) => p && (p.body || p.block.text.trim())), isPrivate: false };
  }

  return { matches, clean, isForeign, read };
})();
