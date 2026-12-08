// A table taller than the space left on a preview page continues on the next page between rows,
// as Word does, instead of moving whole to a new page and running past its end (owner report,
// 8 Dec: a long Engagement details table). Checked by geometry, on A4 and Letter: a long
// Engagement details table, the findings summary of a large report (header row repeated, links
// kept, anchors unique), and a single row taller than a page (kept whole and flagged).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateProjectFile } from '../src/app/project.js';

const require = createRequire(import.meta.url);
const { launch, installed } = require('./harness/driver.cjs');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const dist = here('../dist/rootnote.html');
const sample = () => JSON.parse(readFileSync(here('../release-template/sample-project.rootnote.json'), 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'rootnote-longtable-'));

const lines = (n, what) => Array.from({ length: n }, (_, k) => `Line ${k + 1} of ${what}: scope, limits and conditions agreed with the client.`).join('\n');
const fillRows = (p, value) => {
  const rows = p.project.engagement.rows;
  for (let i = rows.length; i < 20; i++) rows.push({ source: 'custom', label: `Detail ${i}`, enabled: true, format: 'plain', value: value(i) });
  return rows.filter((r) => r.enabled).map((r) => r.label);
};

// Long Engagement details on A4.
const a4 = sample();
const a4Labels = fillRows(a4, (i) => lines(6, `detail ${i}`));
// The same on Letter, with 70 findings so the findings summary runs over several pages.
const letter = sample();
letter.project.paperSize = 'Letter';
const letterLabels = fillRows(letter, (i) => lines(6, `detail ${i}`));
const base = letter.findings.find((f) => f.id === 'F-008');
for (let n = 9; n <= 70; n++) {
  const id = `F-${String(n).padStart(3, '0')}`;
  letter.findings.push({ ...structuredClone(base), id, title: `Security headers missing on host ${n}`,
    details: base.details.filter((b) => b.type === 'text').map((b, j) => ({ ...b, id: `${b.id}x${n}x${j}` })) });
}
letter.project.nextFindingNumber = 71;
// One row taller than a whole page.
const tall = sample();
const tallLabels = fillRows(tall, (i) => (i === 10 ? lines(90, 'the tall row') : 'Short value'));

const files = {};
for (const [name, p] of Object.entries({ a4, letter, tall })) {
  const text = JSON.stringify(p);
  const r = await validateProjectFile(text, Buffer.byteLength(text));
  assert.ok(r.ok, `${name}: ${(r.errors || []).join('; ')}`);
  files[name] = join(dir, `${name}.rootnote.json`);
  writeFileSync(files[name], text);
}

const INFO = `(() => {
  const pv = document.querySelector('[data-testid=preview]'), pages = [...pv.querySelectorAll('.pv-page')];
  const pieces = (sel) => [...pv.querySelectorAll(sel)];
  const eng = pieces('table.pv-engagement'), sum = pieces('table.pv-summary');
  const ids = [...pv.querySelectorAll('[id]')].map((e) => e.id);
  return {
    eng: { pages: eng.map((t) => pages.indexOf(t.closest('.pv-page'))), labels: eng.flatMap((t) => [...t.tBodies[0].rows].map((tr) => tr.cells[0].textContent)),
      opens: eng.slice(1).every((t) => t === t.parentElement.firstElementChild), heading: /^H[12]$/.test(eng[0].previousElementSibling?.tagName ?? '') },
    sum: { pages: sum.map((t) => pages.indexOf(t.closest('.pv-page'))), heads: sum.map((t) => t.tHead?.textContent ?? ''),
      rows: sum.flatMap((t) => [...t.tBodies[0].rows].map((tr) => tr.querySelector('a')?.getAttribute('href') ?? '')) },
    targets: [...pv.querySelectorAll('table.pv-summary a[href^="#"]')].every((a) => !!pv.querySelector(a.getAttribute('href'))),
    duplicateIds: ids.length - new Set(ids).size,
    past: [...pv.querySelectorAll('table')].filter((t) => !t.classList.contains('pv-overflow') && t.getBoundingClientRect().bottom > t.closest('.pv-body').getBoundingClientRect().bottom + 1).length,
    flagged: [...pv.querySelectorAll('table.pv-overflow')].map((t) => [...t.tBodies[0].rows].map((tr) => tr.cells[0].textContent)),
    paper: document.querySelector('.pv-page').style.width,
  };
})()`;

const consecutive = (pg) => pg.every((v, i) => v === pg[0] + i);

for (const [engine, port] of [['chrome', 9593], ['firefox', 9693]]) test(`long tables flow across preview pages in ${engine}`, { skip: !installed(engine) && `${engine} not installed`, timeout: 300000 }, async (t) => {
  assert.ok(existsSync(dist), 'run npm run build first');
  const b = await launch(engine, port);
  const preview = async (file, count) => {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await b.setFile('[data-testid=open-input]', file);
    assert.ok(await b.waitFor(`window.__fieldnote.snapshot().findings.length === ${count}`, 90000));
    await b.evaluate("[...document.querySelectorAll('.navitem')].find((e) => e.textContent.trim().startsWith('Preview')).click()");
    assert.ok(await b.waitFor("!!document.querySelector('[data-testid=preview] table.pv-engagement') && !!document.querySelector('[data-testid=preview] h1.pv-finding')", 90000));
    return b.evaluate(INFO);
  };
  try {
    await t.test('a long Engagement details table on A4', async () => {
      const r = await preview(files.a4, 8);
      assert.ok(r.eng.pages.length > 1 && consecutive(r.eng.pages), 'split over consecutive pages');
      assert.deepEqual(r.eng.labels, a4Labels, 'every row once, in order');
      assert.ok(r.eng.opens && r.eng.heading, 'continuations open their page; the heading stays with the table');
      assert.equal(r.past, 0, 'no table runs past the end of its page');
      assert.deepEqual(r.flagged, []);
      assert.equal(r.duplicateIds, 0);
    });
    await t.test('Letter: Engagement details and a 70-finding summary keep rows, header and links', async () => {
      const r = await preview(files.letter, 70);
      assert.equal(r.paper, '816px', 'Letter width');
      assert.deepEqual(r.eng.labels, letterLabels);
      assert.ok(r.sum.pages.length > 1 && consecutive(r.sum.pages), 'the summary is split over consecutive pages');
      assert.ok(r.sum.heads.every((x) => x && x === r.sum.heads[0]), 'each piece repeats the header row');
      assert.equal(r.sum.rows.length, 70, 'every finding once');
      assert.deepEqual(r.sum.rows, [...new Set(r.sum.rows)], 'no row repeated');
      assert.ok(r.targets, 'every summary link reaches its finding');
      assert.equal(r.duplicateIds, 0, 'no duplicate anchors');
      assert.equal(r.past, 0);
      assert.deepEqual(r.flagged, []);
    });
    await t.test('a row taller than a page stays whole, is flagged, and the rest flows', async () => {
      const r = await preview(files.tall, 8);
      assert.deepEqual(r.eng.labels, tallLabels, 'every row once, in order');
      assert.deepEqual(r.flagged, [['Detail 10']], 'only the tall row, alone, is flagged');
      assert.equal(r.past, 0, 'no other table runs past its page');
    });
    assert.deepEqual(b.errors, [], 'page errors or CSP violations');
    assert.deepEqual(b.requests, [], 'network requests');
  } finally { await b.close(); }
});
