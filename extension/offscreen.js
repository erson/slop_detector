// Runs MiniLM for the service worker, which Chrome would stop and reload
// (46 MB) after every short pause. Closes itself to give the memory back.
const IDLE = 5 * 60 * 1000;
let timer;

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.target !== 'offscreen') return;
  clearTimeout(timer);
  (async () => {
    const scores = [];
    for (const text of message.texts) scores.push(await window.neuralScore(text));
    return { scores };
  })()
    .catch((error) => ({ error: String(error) }))
    .then((answer) => {
      respond(answer);
      clearTimeout(timer);
      timer = setTimeout(() => window.close(), IDLE);
    });
  return true;
});
