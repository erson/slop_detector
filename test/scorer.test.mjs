// Run `npm run build` first: the model is downloaded, not committed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createPhraseFinder, createScorer, expandTemplate } from '../extension/scorer.js';

const data = (name) => JSON.parse(readFileSync(new URL(`../extension/data/${name}.json`, import.meta.url)));
const find = createPhraseFinder(data('phrases'));
const { judge } = createScorer(data('rank'));
const marked = (text) => find(text).map((m) => text.slice(m.start, m.end));

test('expands templates', () => {
  assert.deepEqual(expandTemplate('{a|b} c {d|e}'), ['a c d', 'a c e', 'b c d', 'b c e']);
});

test('finds clichés and maps them back onto the original text', () => {
  assert.deepEqual(marked('Hi,\n  I hope  this\nemail finds you well.'), ['hope  this\nemail finds you well']);
  assert.deepEqual(marked('Here’s the thing. It rained.'), ['Here’s the thing']);
});

test('respects word boundaries and context', () => {
  assert.deepEqual(marked('Let that sink in.'), ['Let that sink in']);
  assert.deepEqual(marked('Let that sink into the sand.'), []);
});

test('finds contrast constructions', () => {
  assert.deepEqual(marked('It’s not just a calendar. It’s a habit.'), ['It’s not just a calendar. It’s']);
});

test('leaves Turkish text alone', () => {
  assert.deepEqual(marked('Bugün hava çok güzel, İstanbul’da yürüyüşe çıktık.'), []);
});

test('gives no verdict on short text', () => {
  assert.equal(judge('Too short to say anything about.'), null);
  assert.equal(judge('şğü '.repeat(60)), null);
});
