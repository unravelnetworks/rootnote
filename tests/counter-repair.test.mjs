// Counters behind the highest id: the message names the counter, the highest id and the value
// needed; a file whose only failures are such counters can be opened as a repaired copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openProjectFile, repairCountersText } from '../src/app/project.js';

const sample = readFileSync(fileURLToPath(new URL('../release-template/sample-project.rootnote.json', import.meta.url)), 'utf8');
const bytes = (s) => new TextEncoder().encode(s).length;
const highest = (list, cut) => Math.max(...list.map((x) => Number(x.id.slice(cut))));
const variant = (mutate) => { const d = JSON.parse(sample); mutate(d); return JSON.stringify(d, null, 2); };
const open = (raw) => openProjectFile(raw, bytes(raw));

test('the counter message gives the value, the highest id and the value needed', async () => {
  const d = JSON.parse(sample);
  const hf = highest(d.findings, 2);
  const raw = variant((x) => { x.project.nextFindingNumber = hf; });
  const r = await open(raw);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e === `project.nextFindingNumber: is ${hf}, but the highest finding id is ${hf}. It must be ${hf + 1} or higher`), r.errors.join('\n'));
  assert.equal(r.onlyCounters, true);
  assert.deepEqual(r.counterIssues, [{ field: 'nextFindingNumber', value: hf, highest: hf, max: 999 }]);
});

test('a file whose only problem is its counters opens as a repaired copy with only the counters raised', async () => {
  const d = JSON.parse(sample);
  const hf = highest(d.findings, 2);
  const hi = highest(d.images, 4);
  const raw = variant((x) => { x.project.nextFindingNumber = hf; x.project.nextImageNumber = 1; });
  const r = await open(raw);
  assert.equal(r.onlyCounters, true);
  assert.equal(r.counterIssues.length, 2);
  const fix = repairCountersText(raw, r.counterIssues);
  assert.equal(fix.ok, true);
  assert.deepEqual(fix.changes, [{ field: 'nextFindingNumber', from: hf, to: hf + 1 }, { field: 'nextImageNumber', from: 1, to: hi + 1 }]);
  assert.equal(fix.bytes, bytes(fix.text));
  const again = await open(fix.text);
  assert.equal(again.ok, true, (again.errors || []).join('\n'));
  assert.equal(again.project.project.nextFindingNumber, hf + 1);
  assert.equal(again.project.project.nextImageNumber, hi + 1);
  // Nothing else changed: same findings, ids and images.
  const before = JSON.parse(raw);
  assert.deepEqual(again.project.findings.map((f) => f.id), before.findings.map((f) => f.id));
  assert.deepEqual(again.project.images.map((im) => im.id), before.images.map((im) => im.id));
});

test('a counter already above the highest id is left alone; only the one behind is raised', async () => {
  const d = JSON.parse(sample);
  const hi = highest(d.images, 4);
  const raw = variant((x) => { x.project.nextFindingNumber = 500; x.project.nextImageNumber = hi; });
  const r = await open(raw);
  assert.deepEqual(r.counterIssues.map((i) => i.field), ['nextImageNumber']);
  const fix = repairCountersText(raw, r.counterIssues);
  assert.equal(JSON.parse(fix.text).project.nextFindingNumber, 500);
  assert.equal(JSON.parse(fix.text).project.nextImageNumber, hi + 1);
});

test('counters together with any other problem are not offered a repair', async () => {
  const raw = variant((x) => { x.project.nextFindingNumber = 1; x.findings[0].id = 'X-1'; });
  const r = await open(raw);
  assert.equal(r.ok, false);
  assert.notEqual(r.onlyCounters, true);
});

test('an exhausted range cannot be repaired', () => {
  const fix = repairCountersText(sample, [{ field: 'nextFindingNumber', value: 999, highest: 999, max: 999 }]);
  assert.equal(fix.ok, false);
  assert.match(fix.error, /no free finding number is left/);
});

test('a file that differs from the one checked is refused', () => {
  const fix = repairCountersText(variant((x) => { x.project.nextFindingNumber = 900; }), [{ field: 'nextFindingNumber', value: 3, highest: 8, max: 999 }]);
  assert.equal(fix.ok, false);
});
