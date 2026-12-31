// Downloads the Slop Sans model at a pinned commit, verifies it and packages
// the extension. Upstream data is not committed here: see README, "Lisans".
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expandTemplate } from '../extension/scorer.js';

const COMMIT = 'af4222c3fc2cca9315d18497eb586ce90ff28d8c';
const FILES = {
  'source/mined.txt': 'a44ec7bb14c0058d3fb1098e6fa5453f8ea4169aff17ce701a7be10e3fa8e15d',
  'source/cues.txt': '9017666a4ceb419ebef9bd71f725023313002a068590ca5af7f50a28a9943006',
  'source/phrases.txt': '6a3c74e2fbeccdab3608751635a41a49ddcdbf73b31341fdd6dde7a40ae73aa9',
  'source/training.txt': 'cfab741f12923a4ca309ea7d0783a9d800d368886d2a45ff8d07228b3653f1f5',
  'source/rank.json': '2f35b9506242bb522712f08ed1fedd14d7aecb668bc116bbcd7d48ab7611b99f',
  'dist/OFL.txt': '5dd548d31a85f756e01d63e00d7faf1e324103ed3e9102fcbbabf2cc2db6dd39',
  'dist/neural.js': 'cb47e7885b4fa0e0ae9890b735962c883531fbeb79b89c65b3474a08bd0d901f',
  'dist/ThirdPartyNotices.txt': 'cc1da6df7b037762a25ab77920be98e6dc0ca70a1aabe681db20b58b0cd602a3',
  'dist/EcoGPT-LICENSE.txt': 'db50269a43edeabfc14ed86771385b8594a3a4da6ffe739528fdf1d816495954',
};

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

async function upstream(path) {
  const cached = `.cache/${COMMIT}/${path}`;
  const digest = (data) => createHash('sha256').update(data).digest('hex');
  let data = await readFile(cached).catch(() => null);
  if (!data || digest(data) !== FILES[path]) {
    const url = `https://raw.githubusercontent.com/context-dot-dev/slopsans/${COMMIT}/${path}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    data = Buffer.from(await response.arrayBuffer());
    if (digest(data) !== FILES[path]) throw new Error(`${path}: checksum mismatch`);
    await mkdir(cached.slice(0, cached.lastIndexOf('/')), { recursive: true });
    await writeFile(cached, data);
  }
  return data.toString('utf8');
}

const lines = (text) => text.trim().split('\n').map((l) => l.trim()).filter(Boolean);

// Upstream's small Naive Bayes over word pairs (learned_pairs in build.py).
function learnedPairs(training) {
  const pairs = [];
  for (const block of training.trim().split('\n\n')) {
    const rows = lines(block).map((l) => l.split(/\s+/));
    const labels = rows.map((r) => r[0]);
    const weigh = (column) => {
      const values = rows.map((r) => r[column]);
      const unique = [...new Set(values)];
      const probability = (label, token) =>
        (rows.filter((r) => r[0] === label && r[column] === token).length + 1) /
        (labels.filter((l) => l === label).length + unique.length);
      return unique.map((v) => [v, Math.log(probability('+', v) / probability('-', v))]);
    };
    for (const [a, x] of weigh(1)) {
      for (const [b, y] of weigh(2)) if (x + y >= 1.1) pairs.push(`${a} ${b}`);
    }
  }
  return pairs;
}

const CUES = [
  "here's the thing", 'the best part?', 'the best part', 'read that again', 'buckle up',
  "let's dive in", 'the good news', 'the bad news', 'let that sink in', "here's the catch",
  'the bottom line', 'the key takeaway', 'the takeaway', 'think again', 'picture this',
  'imagine this', 'full stop',
];

function contrasts() {
  const rules = [];
  for (const [prefix, suffix] of [
    ["it's", "it's"], ['it is', 'it is'], ['is', 'it is'],
    ["it's", 'it is'], ['it is', "it's"], ['is', "it's"],
  ]) {
    for (const separator of [', ', '. ', ' — ']) {
      rules.push({ prefix: `${prefix} not just `, min: 1, max: 32, suffix: separator + suffix });
    }
  }
  for (const [prefix, suffix] of [
    ["you don't need more ", ', you need'], ["that's where ", ' comes into play'],
    ['this is where ', ' comes into play'], ['where ', ' comes into play'],
    ['stop ', ', start'], ['stop ', ' and start'],
    ["it's not about ", ", it's about"], ["it's not about ", ". it's about"],
    ["this isn't ", ", it's"], ["it's not ", ", it's"], ["it's not ", ". it's"],
  ]) rules.push({ prefix, min: 2, max: 28, suffix });
  return rules;
}

const [mined, cueLines, templates, training, rank, ofl, neural, notices, ecogpt] = await Promise.all(
  Object.keys(FILES).map(upstream),
);
const cues = new Set(CUES);
const phrases = new Set(
  [...lines(mined), ...lines(cueLines), ...lines(templates).flatMap(expandTemplate), ...learnedPairs(training)]
    .filter((p) => !cues.has(p)),
);
const model = JSON.parse(rank);

await rm('extension/data', { recursive: true, force: true });
await mkdir('extension/data', { recursive: true });
await mkdir('dist', { recursive: true });
await writeFile('extension/data/rank.json', JSON.stringify({ threshold: model.threshold, weights: model.weights }));
await writeFile('extension/data/phrases.json', JSON.stringify({ phrases: [...phrases], cues: CUES, contrasts: contrasts() }));
await writeFile('extension/data/neural.js', neural);
await writeFile('extension/licenses/SlopSans-OFL.txt', ofl);
await writeFile('extension/licenses/ThirdPartyNotices.txt', notices);
await writeFile('extension/licenses/EcoGPT-LICENSE.txt', ecogpt);
await rm('dist/slop-detector.zip', { force: true });
execFileSync('zip', ['-qr', '../dist/slop-detector.zip', '.'], { cwd: 'extension' });
console.log(`${phrases.size} phrases, ${Object.keys(model.weights).length} weights -> dist/slop-detector.zip`);
