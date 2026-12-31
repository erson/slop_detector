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

// The model only knows English. Other languages must not get a verdict.
async function judgePassage(judge, text) {
  const { languages } = await chrome.i18n.detectLanguage(text);
  const language = languages[0]?.language ?? 'und';
  if (language !== 'en') return { status: 'language', language };
  const result = judge(text);
  return result ? { status: 'scored', ...result } : { status: 'short' };
}

async function analyse({ blocks, passages }) {
  const { judge, find } = await ready();
  return {
    blocks: blocks.map(find),
    passages: await Promise.all(passages.map((text) => judgePassage(judge, text))),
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
