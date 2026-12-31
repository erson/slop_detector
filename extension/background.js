import { createPhraseFinder, createScorer } from './scorer.js';

// Kept in the worker so that open tabs do not each hold a copy of the model.
const load = async (name) => (await fetch(chrome.runtime.getURL(`data/${name}.json`))).json();
let engines;
function ready() {
  engines ??= Promise.all([load('rank'), load('phrases')])
    .then(([rank, phrases]) => ({ judge: createScorer(rank).judge, find: createPhraseFinder(phrases) }))
    .catch((error) => {
      engines = undefined;
      throw error;
    });
  return engines;
}

// Shares one hidden page between tabs. It is only opened when a post needs it.
let opening;
async function neuralScores(texts) {
  const open = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (!open.length) {
    opening ??= chrome.offscreen
      .createDocument({
        url: 'offscreen.html',
        reasons: ['BLOBS'],
        justification: 'Runs the MiniLM model, whose WebAssembly is loaded from a blob.',
      })
      .finally(() => (opening = undefined));
    await opening;
  }
  const answer = await chrome.runtime.sendMessage({ target: 'offscreen', texts });
  if (!answer || answer.error) throw new Error(answer?.error ?? 'MiniLM did not answer');
  return answer.scores;
}

// Measured on short posts; see README. Unlike the font model's threshold this
// is ours: upstream's 0.5 flagged 8% of human tweets.
const POST_CUTOFF = 0.65;

async function judgePosts(posts) {
  const languages = await Promise.all(
    posts.map(async ({ text, lang }) => {
      if (/^[a-z]{2}\b/.test(lang)) return lang.split('-')[0];
      return (await chrome.i18n.detectLanguage(text)).languages[0]?.language ?? 'und';
    }),
  );
  const english = posts.filter((_, i) => languages[i] === 'en');
  const scores = english.length ? await neuralScores(english.map((p) => p.text.split(' ', 160).join(' '))) : [];
  return languages.map((language) => {
    if (language !== 'en') return { status: 'language', language };
    const score = scores.shift();
    return { status: 'scored', score, flagged: score >= POST_CUTOFF };
  });
}

// The model only knows English. Other languages must not get a verdict.
async function judgePassage(judge, text) {
  const { languages } = await chrome.i18n.detectLanguage(text);
  const language = languages[0]?.language ?? 'und';
  if (language !== 'en') return { status: 'language', language };
  const result = judge(text);
  return result ? { status: 'scored', ...result } : { status: 'short' };
}

async function analyse({ blocks, passages, posts }) {
  const { judge, find } = await ready();
  return {
    blocks: blocks.map(find),
    passages: await Promise.all(passages.map((text) => judgePassage(judge, text))),
    posts: posts.length ? await judgePosts(posts) : [],
  };
}

function setBadge(tabId, count) {
  chrome.action.setBadgeBackgroundColor({ tabId, color: '#c81e34' });
  chrome.action.setBadgeText({ tabId, text: count ? String(count) : '' });
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type === 'badge') {
    if (sender.tab) setBadge(sender.tab.id, message.count);
    return;
  }
  if (message.type !== 'analyse') return;
  analyse(message).then(respond, (error) => respond({ error: String(error) }));
  return true;
});
