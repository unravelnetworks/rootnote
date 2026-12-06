// A code block taller than the space left on a preview page continues on the next page between
// lines, as Word flows it, instead of moving whole to a new page and running past its end (owner
// report, 6 Dec: each long transcript part started a new page). A single line taller than a page
// (a minified response) is split between characters. Checked by geometry, not only by flags.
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

const code = (n, tag) => Array.from({ length: n }, (_, i) => `{"role": "${i % 2 ? 'assistant' : 'user'}", "content": "${tag} line ${i + 1}"},`).join('\n');
// The third is one line of about 19,000 characters, taller than a page once wrapped.
const parts = [code(380, 'part1'), code(380, 'part2'), `[${Array.from({ length: 1500 }, (_, i) => `"v${i}"`).join(',')}]`.padEnd(19000, '0')];
const ids = ['Ctx1', 'Ctx2', 'Ctx3'];
const p = JSON.parse(readFileSync(here('../release-template/sample-project.rootnote.json'), 'utf8'));
p.project.findingCustomSections = ids.map((id, i) => ({ id, title: `Transcript part ${i + 1}` }));
p.project.sections.finding.push(...p.project.findingCustomSections.map((s) => ({ key: `fsec-${s.id}`, label: s.title, enabled: true })));
for (const f of p.findings) f.sectionText ??= {};
p.findings[0].sectionText = Object.fromEntries(ids.map((id, i) => [id, { text: parts[i], format: 'code' }]));
const file = join(mkdtempSync(join(tmpdir(), 'rootnote-longcode-')), 'long-code.rootnote.json');
writeFileSync(file, JSON.stringify(p));

for (const [engine, port] of [['chrome', 9591], ['firefox', 9691]]) test(`long code flows across preview pages in ${engine}`, { skip: !installed(engine) && `${engine} not installed`, timeout: 180000 }, async () => {
  assert.ok(existsSync(dist), 'run npm run build first');
  const b = await launch(engine, port);
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await b.setFile('[data-testid=open-input]', file);
    assert.ok(await b.waitFor('window.__fieldnote.snapshot().findings.length === 8', 60000));
    await b.evaluate("[...document.querySelectorAll('.navitem')].find((e) => e.textContent.trim().startsWith('Preview')).click()");
    assert.ok(await b.waitFor("[...document.querySelectorAll('[data-testid=preview] h2')].some((h) => h.textContent === 'Transcript part 3')", 60000));
    const r = await b.evaluate(`(() => {
      const pv = document.querySelector('[data-testid=preview]'), pages = [...pv.querySelectorAll('.pv-page')];
      const pieces = (id) => [...pv.querySelectorAll('pre.pv-code')].filter((e) => e.dataset.section === 'fsec-' + id);
      const head = (t) => [...pv.querySelectorAll('h2')].find((h) => h.textContent === t);
      // Pieces split between lines rejoin with a newline, a piece split inside a line without one.
      const joined = (list) => list.map((e, i) => (i && !e.classList.contains('pv-code-midline') ? String.fromCharCode(10) : '') + e.textContent).join('');
      return {
        // Geometry: every code block ends inside its page body.
        past: [...pv.querySelectorAll('pre.pv-code')].filter((e) => e.getBoundingClientRect().bottom > e.closest('.pv-body').getBoundingClientRect().bottom + 1).length,
        flagged: pv.querySelectorAll('pre.pv-code.pv-overflow').length,
        text: ${JSON.stringify(ids)}.map((id) => joined(pieces(id))),
        pages: ${JSON.stringify(ids)}.map((id) => pieces(id).map((e) => pages.indexOf(e.closest('.pv-page')))),
        midline: pieces('Ctx3').slice(1).some((e) => e.classList.contains('pv-code-midline')),
        continued: ${JSON.stringify(ids)}.map((id) => pieces(id).slice(1).every((e) => e.classList.contains('pv-code-continued') && e === e.parentElement.firstElementChild)),
        // A heading may open a page only when the page before had no room for it and two code lines.
        roomBefore: [1, 2, 3].map((n) => {
          const hd = head('Transcript part ' + n);
          if (hd !== hd.parentElement.firstElementChild) return null;
          const prev = pages[pages.indexOf(hd.closest('.pv-page')) - 1].querySelector('.pv-body');
          return Math.round(prev.clientHeight - (prev.lastElementChild.getBoundingClientRect().bottom - prev.getBoundingClientRect().top));
        }),
        needed: Math.round(head('Transcript part 2').getBoundingClientRect().height + 2 * parseFloat(getComputedStyle(pieces('Ctx2')[0]).lineHeight) + 30),
        headWithCode: ${JSON.stringify(ids)}.map((id, i) => head('Transcript part ' + (i + 1)).nextElementSibling === pieces(id)[0]),
      };
    })()`);
    assert.equal(r.past, 0, 'no code block runs past the end of its page');
    assert.equal(r.flagged, 0, 'no code block is flagged as overflowing');
    assert.deepEqual(r.text, parts, 'the text is kept (these use newline line breaks only)');
    for (const pg of r.pages) {
      assert.ok(pg.length > 1, 'each long block is split');
      assert.deepEqual(pg, pg.map((_, i) => pg[0] + i), 'pieces follow on consecutive pages');
    }
    assert.ok(r.midline, 'the single long line is split between characters');
    assert.deepEqual(r.continued, [true, true, true], 'each continuation opens its page');
    assert.deepEqual(r.headWithCode, [true, true, true], 'a heading stays with its code');
    for (const room of r.roomBefore) if (room !== null) assert.ok(room < r.needed, `a heading opened a new page with ${room}px left (needs ${r.needed}px)`);
    assert.deepEqual(b.errors, [], 'page errors or CSP violations');
    assert.deepEqual(b.requests, [], 'network requests');
  } finally { await b.close(); }
});
