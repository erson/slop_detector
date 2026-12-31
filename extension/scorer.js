// Slop Sans's passage scorer and phrase rules, ported from its OpenType tables.
// Pure functions: no DOM and no chrome.* so that Node can test them.

export const MIN_WORDS = 45;
export const MAX_WORDS = 160;

// Must stay identical to cleanPassage() upstream: the weights were fitted on
// this exact normalisation.
export function cleanPassage(input) {
  return input
    .trim()
    .split(/\s+/, MAX_WORDS)
    .join(' ')
    .replaceAll('’', "'")
    .replaceAll('\\n', ' ')
    .replace(/[0-9]+/g, '0')
    .replace(/[^a-zA-Z0 ,.'?!:;-]+/g, ' ')
    .replace(/ +/g, ' ')
    .trim();
}

export function createScorer({ threshold, weights }) {
  const table = new Map(Object.entries(weights));
  const longest = Math.max(...[...table.keys()].map((k) => k.length));

  function score(cleaned) {
    const text = ` ${cleaned} `;
    let total = 0;
    for (let i = 0; i < text.length; i++) {
      for (let n = 1; n <= longest && i + n <= text.length; n++) {
        total += table.get(text.slice(i, i + n)) ?? 0;
      }
    }
    return total;
  }

  // null means "too little usable English text to judge", never "human".
  function judge(input) {
    if (input.trim().split(/\s+/, MIN_WORDS).length < MIN_WORDS) return null;
    const cleaned = cleanPassage(input);
    if (cleaned.length > 8000 || cleaned.split(' ').length < 40) return null;
    const value = score(cleaned);
    return { score: value, flagged: value >= threshold };
  }

  return { score, judge };
}

export function expandTemplate(line) {
  return line
    .split(/[{}]/)
    .map((part) => part.split('|'))
    .reduce((heads, options) => heads.flatMap((h) => options.map((o) => h + o)), ['']);
}

const KEY = 5;
const LETTER = /\p{L}/u;

// Lower-cases ASCII, collapses whitespace and remembers where every character
// came from, so that matches can be mapped back onto the page.
function normalise(raw) {
  let text = '';
  const origin = [];
  for (let i = 0; i < raw.length; i++) {
    let c = raw[i];
    if (/\s/.test(c)) {
      if (text.endsWith(' ')) continue;
      c = ' ';
    } else if (c === '’') c = "'";
    else if (c >= 'A' && c <= 'Z') c = c.toLowerCase();
    text += c;
    origin.push(i);
  }
  return { text, origin };
}

export function createPhraseFinder({ phrases, cues, contrasts }) {
  const index = new Map();
  for (const phrase of phrases) {
    if (phrase.length < KEY) continue;
    const key = phrase.slice(0, KEY);
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(phrase);
  }
  for (const [key, set] of index) {
    index.set(key, [...set].sort((a, b) => b.length - a.length));
  }
  const cueList = [...cues].sort((a, b) => b.length - a.length);
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = contrasts.map(({ prefix, min, max, suffix }) => ({
    prefix,
    regex: new RegExp(`${escape(prefix)}[a-z '-]{${min},${max}}?${escape(suffix)}(?!\\p{L})`, 'uy'),
  }));

  function matchAt(text, i) {
    const ends = (n) => !LETTER.test(text[i + n] ?? ' ');
    for (const { prefix, regex } of patterns) {
      if (!text.startsWith(prefix, i)) continue;
      regex.lastIndex = i;
      const found = regex.exec(text);
      if (found) return found[0].length;
    }
    for (const phrase of index.get(text.slice(i, i + KEY)) ?? []) {
      if (text.startsWith(phrase, i) && ends(phrase.length)) return phrase.length;
    }
    for (const cue of cueList) {
      if (!text.startsWith(cue, i) || !ends(cue.length)) continue;
      // "let that sink in" is a cue; "let that sink in the tub" is not.
      if (/[a-z]$/.test(cue) && /^ \p{L}/u.test(text.slice(i + cue.length, i + cue.length + 3))) continue;
      return cue.length;
    }
    return 0;
  }

  return function find(raw) {
    const { text, origin } = normalise(raw);
    const found = [];
    for (let i = 0; i < text.length; i++) {
      if (!/[a-z]/.test(text[i]) || LETTER.test(text[i - 1] ?? ' ')) continue;
      const length = matchAt(text, i);
      if (!length) continue;
      found.push({
        start: origin[i],
        end: origin[i + length - 1] + 1,
        phrase: text.slice(i, i + length),
      });
      i += length - 1;
    }
    return found;
  };
}
