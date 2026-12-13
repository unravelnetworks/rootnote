// Which check stops which export (255 item 5, Codex 258): explicit `stops`, never read from the
// wording. A hidden section is a choice, not a problem.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checklist } from '../src/editor/checklist.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../release-template/${name}`, import.meta.url), 'utf8'));
const stopsOf = (doc) => checklist(doc).filter((w) => w.stops).map((w) => [...w.stops].sort());

test('the classic sample stops nothing, and its hidden Evidence section is a choice', () => {
  const w = checklist(load('sample-project.rootnote.json'));
  assert.deepEqual(w.filter((x) => x.stops), []);
  const choices = w.filter((x) => x.choice);
  assert.equal(choices.length, 1);
  assert.equal(choices[0].text, 'Evidence is hidden in the report. Its content stays saved.');
  assert.ok(!w.some((x) => /export will fail/.test(x.text)), 'no wording carries the rule');
});

test('a score in another CVSS version stops all four outputs when CVSS is shown, only the CSV when hidden', () => {
  const doc = load('sample-project.rootnote.json');
  doc.findings[0].cvss = load('sample-project-cvss40.rootnote.json').findings[0].cvss;
  assert.deepEqual(stopsOf(doc), [['csv', 'markdown', 'pdf', 'word']]);
  doc.project.scoring.mode = 'severity';
  assert.deepEqual(stopsOf(doc), [['csv']]);
});

test('a missing screenshot stops Word, PDF and Markdown, not the CSV', () => {
  const doc = load('sample-project.rootnote.json');
  const ref = doc.findings[0].details.find((b) => b.type === 'image');
  doc.images = doc.images.filter((im) => im.id !== ref.imageId);
  assert.deepEqual(stopsOf(doc), [['markdown', 'pdf', 'word']]);
});
