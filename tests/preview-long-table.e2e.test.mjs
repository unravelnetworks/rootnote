// A table taller than the space left on a preview page continues on the next page between rows,
// as Word does, instead of moving whole to a new page and running past its end (owner report,
// 8 Dec: a long Engagement details table). Checked by geometry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { launch, installed } = require('./harness/driver.cjs');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const dist = here('../dist/rootnote.html');

const p = JSON.parse(readFileSync(here('../release-template/sample-project.rootnote.json'), 'utf8'));
const rows = p.project.engagement.rows;
const added = 20 - rows.length;
for (let i = 0; i < added; i++) rows.push({ source: 'custom', label: `Detail ${i + 1}`, enabled: true, format: 'plain',
  value: Array.from({ length: 6 }, (_, k) => `Line ${k + 1} of detail ${i + 1}: scope, limits and conditions agreed with the client.`).join('\n') });
const labels = rows.filter((r) => r.enabled).map((r) => r.label);
const file = join(mkdtempSync(join(tmpdir(), 'rootnote-longtable-')), 'long-table.rootnote.json');
writeFileSync(file, JSON.stringify(p));

for (const [engine, port] of [['chrome', 9593], ['firefox', 9693]]) test(`a long table flows across preview pages in ${engine}`, { skip: !installed(engine) && `${engine} not installed`, timeout: 180000 }, async () => {
  assert.ok(existsSync(dist), 'run npm run build first');
  const b = await launch(engine, port);
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await b.setFile('[data-testid=open-input]', file);
    assert.ok(await b.waitFor('window.__fieldnote.snapshot().findings.length === 8', 60000));
    await b.evaluate("[...document.querySelectorAll('.navitem')].find((e) => e.textContent.trim().startsWith('Preview')).click()");
    assert.ok(await b.waitFor("!!document.querySelector('[data-testid=preview] table.pv-engagement')", 60000));
    const r = await b.evaluate(`(() => {
      const pv = document.querySelector('[data-testid=preview]'), pages = [...pv.querySelectorAll('.pv-page')];
      const parts = [...pv.querySelectorAll('table.pv-engagement')];
      return {
        parts: parts.length,
        pages: parts.map((t) => pages.indexOf(t.closest('.pv-page'))),
        labels: parts.flatMap((t) => [...t.tBodies[0].rows].map((tr) => tr.cells[0].textContent)),
        past: [...pv.querySelectorAll('table')].filter((t) => t.getBoundingClientRect().bottom > t.closest('.pv-body').getBoundingClientRect().bottom + 1).length,
        flagged: pv.querySelectorAll('table.pv-overflow').length,
        continuedOpensPage: parts.slice(1).every((t) => t === t.parentElement.firstElementChild),
        headingWithTable: parts[0].previousElementSibling?.tagName === 'H1' || parts[0].previousElementSibling?.tagName === 'H2',
      };
    })()`);
    assert.ok(r.parts > 1, 'the long table is split');
    assert.deepEqual(r.pages, r.pages.map((_, i) => r.pages[0] + i), 'pieces follow on consecutive pages');
    assert.deepEqual(r.labels, labels, 'every row once, in order');
    assert.equal(r.past, 0, 'no table runs past the end of its page');
    assert.equal(r.flagged, 0, 'no table is flagged as overflowing');
    assert.ok(r.continuedOpensPage, 'each continuation opens its page');
    assert.ok(r.headingWithTable, 'the heading stays with the table');
    assert.deepEqual(b.errors, [], 'page errors or CSP violations');
    assert.deepEqual(b.requests, [], 'network requests');
  } finally { await b.close(); }
});
