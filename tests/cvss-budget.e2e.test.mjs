// A CVSS vector refused by the 25 MB budget is not left on screen as if it were stored: the box
// and menus go back to the stored value and the note says it was not saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createEmptyProject, defaultFormats, LIMITS } from '../src/app/project.js';
import { APP_VERSION } from '../src/app/version.js';
import { TEST_BUDGET_DIST, TEST_FILE_BYTES } from './harness/test-budget.mjs';

const require = createRequire(import.meta.url);
const { launch, installed } = require('./harness/driver.cjs');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
// The test-only budget build (25 MiB project limit): see tests/harness/test-budget.mjs.
const dist = TEST_BUDGET_DIST;
const snap = 'window.__fieldnote.snapshot()';
const V31 = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H';
const V40 = 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N';

function crc32(buf) {
  let crc = 0xffffffff;
  for (const x of buf) { crc ^= x; for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1; }
  return (crc ^ 0xffffffff) >>> 0;
}
/** Random-pixel PNG stored uncompressed, so its size is about w*h*3 bytes. */
function noisyPng(w, h) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = randomBytes((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 0 })), chunk('IEND', Buffer.alloc(0))]);
}

/** A valid current-schema project 16 bytes under the limit; finding 1 has no vector, finding 2 a 3.1 vector. */
function nearLimitProject() {
  const p = createEmptyProject(new Date('2026-11-12T00:00:00.000Z'));
  p.appVersion = APP_VERSION;
  p.project.title = 'Near budget CVSS';
  const png = noisyPng(800, 870);
  p.images = Array.from({ length: 9 }, (_, i) => ({ id: `IMG-000${i + 1}`, mime: 'image/png', dataUrl: `data:image/png;base64,${png.toString('base64')}`,
    width: 800, height: 870, bytes: png.length, sha256: createHash('sha256').update(png).digest('hex'), caption: 'Synthetic', tallMode: 'fit' }));
  p.findings = Array.from({ length: 20 }, (_, i) => ({ id: `F-${String(i + 1).padStart(3, '0')}`, title: `Budget finding ${i + 1}`, rating: null, cvss: i === 1 ? V31 : null,
    affectedAssets: [], description: '', impact: '', threat: '', recommendation: '', formats: defaultFormats(), details: [], status: 'open',
    evidence: i ? [] : p.images.map((im) => im.id), references: [], cwe: '', vulnerabilityType: '', sectionText: {}, partText: {} }));
  p.project.nextFindingNumber = 21;
  p.project.nextImageNumber = 10;
  let need = TEST_FILE_BYTES - 16 - Buffer.byteLength(JSON.stringify(p));
  for (const f of p.findings) for (const k of ['description', 'impact', 'threat', 'recommendation']) {
    const n = Math.min(need, LIMITS.text);
    f[k] = 'x'.repeat(n);
    need -= n;
  }
  assert.equal(need, 0, 'padding capacity');
  return JSON.stringify(p);
}

test('a CVSS vector refused by the budget is not shown as stored', { skip: !installed('chrome') && 'chrome not installed', timeout: 180000 }, async (t) => {
  assert.ok(existsSync(dist), 'run npm run build first');
  mkdirSync(here('./out'), { recursive: true });
  const file = here('./out/cvss-near-limit.json');
  writeFileSync(file, nearLimitProject());
  const b = await launch('chrome', 9541);
  const paste = (v) => `(() => { const i = document.querySelector('[data-testid=cvss]'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('blur', { bubbles: true })); })()`;
  const state = `({ stored: ${snap}.findings[__I__].cvss, input: document.querySelector('[data-testid=cvss]').value, note: document.querySelector('[data-testid=cvss-note]').textContent, kind: document.querySelector('[data-testid=cvss-note]').dataset.kind })`;
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await b.setFile('[data-testid=open-input]', file);
    assert.ok(await b.waitFor(`${snap}.findings.length === 20`, 90000));

    await t.test('empty finding: a 3.1 vector refused by the budget is cleared from the box', async () => {
      await b.evaluate("document.querySelectorAll('.nav li.sortable .navitem')[0].click()");
      await b.evaluate(paste(V31));
      const s = await b.evaluate(state.replace('__I__', '0'));
      assert.equal(s.stored, null);
      assert.equal(s.input, '', 'the box shows what Save writes');
      assert.equal(s.kind, 'error');
      assert.match(s.note, /Not saved: the project is at its size limit\. Not scored\./);
      assert.equal(await b.evaluate("document.querySelector('[data-testid=cvss-AV]').value"), '', 'menus stay empty');
    });

    await t.test('scored finding: a vector in the other version is refused and the 3.1 vector stays', async () => {
      await b.evaluate("document.querySelectorAll('.nav li.sortable .navitem')[1].click()");
      await b.evaluate(paste(V40));
      const s = await b.evaluate(state.replace('__I__', '1'));
      assert.equal(s.stored, V31);
      assert.equal(s.kind, 'error', 'the refused text stays flagged, like any invalid vector');
      assert.match(s.note, /This report uses CVSS 3\.1\..*Still stored: CVSS:3\.1\//);
      assert.equal(await b.evaluate("document.querySelector('[data-testid=cvss-AV]').value"), 'N');
    });
    assert.deepEqual(b.errors, [], 'page errors or CSP violations');
    assert.deepEqual(b.requests, [], 'network requests');
  } finally {
    await b.close();
  }
});

// Over the limit (recovery), Undo is not offered: clearing or replacing a pending finding's
// old score asks first, and Cancel keeps it (a clear that ended recovery used to offer an
// Undo that could not fit).
test('in recovery, clearing a pending score asks first and offers no Undo', { skip: !installed('chrome') && 'chrome not installed', timeout: 180000 }, async (t) => {
  const p = JSON.parse(nearLimitProject());
  p.findings[0].cvss = V31;
  p.schemaVersion = 6;
  delete p.project.findingCustomSections; delete p.project.reportFormats; for (const f of p.findings) delete f.sectionText; // v9 fields
  delete p.project.sectionParts; delete p.project.sectionTemplates; for (const f of p.findings) delete f.partText; // v10 fields
  delete p.project.scoring.cvssVersion;
  const need = TEST_FILE_BYTES - 1 - Buffer.byteLength(JSON.stringify(p));
  if (need < 0) p.findings[0].description = p.findings[0].description.slice(-need); else p.project.executiveSummary = 'x'.repeat(need);
  const raw = JSON.stringify(p);
  assert.equal(Buffer.byteLength(raw), TEST_FILE_BYTES - 1);
  mkdirSync(here('./out'), { recursive: true });
  const file = here('./out/cvss-recovery.json');
  writeFileSync(file, raw);
  const b = await launch('chrome', 9547);
  const clear = "(() => { const i = document.querySelector('[data-testid=cvss]'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()";
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await b.setFile('[data-testid=open-input]', file);
    assert.ok(await b.waitFor(`${snap}.findings.length === 20`, 90000));
    assert.equal(await b.evaluate("!document.querySelector('.recovery').hidden"), true, 'migration takes it over the limit');
    // Check & export over the limit (255 item 5, Codex 258b): Word, PDF and Markdown are stopped
    // and named; the CSV still works, so not "Cannot export yet".
    const review = "(() => { const v = document.querySelector('.panel.review'); return { heading: v.querySelector('[data-testid=review-state]').textContent, sub: v.querySelector('[data-testid=review-sub]')?.textContent ?? '', stops: [...v.querySelectorAll('[data-testid=check-stops]')].map((e) => e.textContent.trim()) }; })()";
    await b.evaluate("[...document.querySelectorAll('.navitem')].find((e) => e.textContent.includes('Check & export')).click()");
    let r = await b.evaluate(review);
    assert.equal(r.heading, 'Some exports are stopped', JSON.stringify(r));
    assert.deepEqual(r.stops, ['Stops: Word, PDF and Markdown']);
    assert.match(r.sub, /^1 stops an export\.( [0-9]+ worth a look\.)? CSV is still available\./);
    await b.evaluate("[...document.querySelectorAll('.navitem')].find((e) => e.textContent === 'Sections & scoring').click()");
    await b.evaluate("(() => { const s = document.querySelector('[data-testid=cvss-report-version]'); s.value = '4.0'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
    assert.ok(await b.waitFor("!!document.querySelector('dialog.confirm')"));
    await b.evaluate("document.querySelector('dialog.confirm [data-confirm]').click()");
    assert.ok(await b.waitFor(`${snap}.project.scoring.cvssVersion === '4.0'`));
    // Over the limit and a score pending in the other CVSS version: now every export is stopped.
    await b.evaluate("[...document.querySelectorAll('.navitem')].find((e) => e.textContent.includes('Check & export')).click()");
    r = await b.evaluate(review);
    assert.equal(r.heading, 'Cannot export yet');
    // CVSS is hidden in this report, so the pending scores stop only the CSV; with the limit, that is all four.
    assert.ok(r.stops.includes('Stops: Word, PDF and Markdown') && r.stops.includes('Stops: CSV'), JSON.stringify(r.stops));
    assert.doesNotMatch(r.sub, /still available/);
    await b.evaluate("document.querySelectorAll('.nav li.sortable .navitem')[0].click()");

    await t.test('Cancel keeps the old score', async () => {
      await b.evaluate(clear);
      assert.ok(await b.waitFor("!!document.querySelector('dialog.confirm')"));
      assert.match(await b.evaluate("document.querySelector('dialog.confirm').textContent"), /Clear the CVSS 3\.1 score of "Budget finding 1"\? This cannot be undone while the project is over the size limit/);
      await b.evaluate("document.querySelector('dialog.confirm button.secondary').click()");
      assert.ok(await b.waitFor("!document.querySelector('dialog.confirm')"));
      assert.equal(await b.evaluate(`${snap}.findings[0].cvss`), V31);
    });

    await t.test('confirming clears it, and no Undo is offered', async () => {
      await b.evaluate(clear);
      assert.ok(await b.waitFor("!!document.querySelector('dialog.confirm')"));
      await b.evaluate("document.querySelector('dialog.confirm [data-confirm]').click()");
      assert.ok(await b.waitFor(`${snap}.findings[0].cvss === null`));
      assert.equal(await b.evaluate("document.querySelector('[data-testid=undo-bar]').hidden"), true);
    });
    assert.deepEqual(b.errors, [], 'page errors or CSP violations');
  } finally {
    await b.close();
  }
});
