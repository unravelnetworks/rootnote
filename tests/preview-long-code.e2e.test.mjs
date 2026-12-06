// A code block taller than the space left on a preview page continues on the next page between
// lines, as Word flows it, instead of moving whole to a new page and running past its end (owner
// report, 6 Dec: each long transcript part started a new page). The text is kept exactly.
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
const parts = [code(380, 'part1'), code(380, 'part2')];
const p = JSON.parse(readFileSync(here('../release-template/sample-project.rootnote.json'), 'utf8'));
p.project.findingCustomSections = [{ id: 'Ctx1', title: 'Transcript part 1' }, { id: 'Ctx2', title: 'Transcript part 2' }];
p.project.sections.finding.push(...p.project.findingCustomSections.map((s) => ({ key: `fsec-${s.id}`, label: s.title, enabled: true })));
for (const f of p.findings) f.sectionText ??= {};
p.findings[0].sectionText = { Ctx1: { text: parts[0], format: 'code' }, Ctx2: { text: parts[1], format: 'code' } };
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
    assert.ok(await b.waitFor("[...document.querySelectorAll('[data-testid=preview] h2')].some((h) => h.textContent === 'Transcript part 2')", 60000));
    const r = await b.evaluate(`(() => {
      const pv = document.querySelector('[data-testid=preview]'), pages = [...pv.querySelectorAll('.pv-page')];
      const pieces = (tag) => [...pv.querySelectorAll('pre.pv-code')].filter((e) => e.textContent.includes(tag + ' line'));
      const head = (t) => [...pv.querySelectorAll('h2')].find((h) => h.textContent === t);
      return {
        overflow: pv.querySelectorAll('pre.pv-code.pv-overflow').length,
        text: ['part1', 'part2'].map((t) => pieces(t).map((e) => e.textContent).join(String.fromCharCode(10))),
        pages: ['part1', 'part2'].map((t) => pieces(t).map((e) => pages.indexOf(e.closest('.pv-page')))),
        continued: ['part1', 'part2'].map((t) => pieces(t).slice(1).every((e) => e.classList.contains('pv-code-continued') && e === e.parentElement.firstElementChild)),
        // A heading may open a page only when the page before had no room for it and two code lines.
        roomBefore: ['Transcript part 1', 'Transcript part 2'].map((t) => {
          const hd = head(t);
          if (hd !== hd.parentElement.firstElementChild) return null;
          const prev = pages[pages.indexOf(hd.closest('.pv-page')) - 1].querySelector('.pv-body');
          return Math.round(prev.clientHeight - (prev.lastElementChild.getBoundingClientRect().bottom - prev.getBoundingClientRect().top));
        }),
        needed: Math.round(head('Transcript part 2').getBoundingClientRect().height + 2 * parseFloat(getComputedStyle(pieces('part2')[0]).lineHeight) + 30),
        headWithCode: ['part1', 'part2'].map((t, i) => head('Transcript part ' + (i + 1)).nextElementSibling === pieces(t)[0]),
      };
    })()`);
    assert.equal(r.overflow, 0, 'no code block runs past a page');
    assert.deepEqual(r.text, parts, 'the text is kept exactly');
    for (const pg of r.pages) {
      assert.ok(pg.length > 1, 'each long block is split');
      assert.deepEqual(pg, pg.map((_, i) => pg[0] + i), 'pieces follow on consecutive pages');
    }
    assert.deepEqual(r.continued, [true, true], 'each continuation opens its page');
    assert.deepEqual(r.headWithCode, [true, true], 'a heading stays with its code');
    for (const room of r.roomBefore) if (room !== null) assert.ok(room < r.needed, `a heading opened a new page with ${room}px left (needs ${r.needed}px)`);
    assert.deepEqual(b.errors, [], 'page errors or CSP violations');
    assert.deepEqual(b.requests, [], 'network requests');
  } finally { await b.close(); }
});
