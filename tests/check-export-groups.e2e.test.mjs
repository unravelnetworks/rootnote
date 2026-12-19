// Check & export (255 item 5): items that stop an export come first under one heading and name
// the exports; other items go to their place ("Go to …", never "Fix"); a deliberate setting is one
// quiet "Your settings" line, not counted; "Cannot export yet" only when every export is stopped.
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
const load = (n) => JSON.parse(readFileSync(here(`../release-template/${n}`), 'utf8'));
// CVSS hidden (Severity only) and one finding scored in CVSS 4.0: only the CSV is stopped.
const csvOnly = load('sample-project.rootnote.json');
csvOnly.project.scoring.mode = 'severity';
csvOnly.findings[0].cvss = load('sample-project-cvss40.rootnote.json').findings[0].cvss;
const file = join(mkdtempSync(join(tmpdir(), 'rootnote-checks-')), 'csv-only.rootnote.json');
writeFileSync(file, JSON.stringify(csvOnly));

const VIEW = `(() => { const v = document.querySelector('.panel.review'); return {
  heading: v.querySelector('[data-testid=review-state]').textContent,
  sub: v.querySelector('.sub')?.textContent ?? '',
  stopsHeading: v.querySelector('[data-testid=check-stops-heading]')?.textContent ?? null,
  stops: [...v.querySelectorAll('[data-testid=check-stops]')].map((e) => e.textContent.trim()),
  settings: v.querySelector('[data-testid=check-choices]')?.textContent ?? null,
  actions: [...v.querySelectorAll('.warnings button.go')].map((e) => e.textContent),
}; })()`;

for (const [engine, port] of [['chrome', 9601], ['firefox', 9701]]) test(`Check & export groups in ${engine}`, { skip: !installed(engine) && `${engine} not installed`, timeout: 180000 }, async (t) => {
  assert.ok(existsSync(dist), 'run npm run build first');
  const b = await launch(engine, port);
  const check = () => b.evaluate("[...document.querySelectorAll('.navitem')].find((e) => e.textContent.includes('Check & export')).click()");
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await t.test('the classic sample: Almost ready, Go to labels, the hidden section as a setting', async () => {
      await b.evaluate("document.querySelector('[data-testid=start-sample]').click()");
      assert.ok(await b.waitFor('window.__fieldnote.snapshot().findings.length === 8', 60000));
      await check();
      const v = await b.evaluate(VIEW);
      assert.equal(v.heading, 'Almost ready');
      assert.match(v.sub, /^2 things you may want to look at\. None of them stop the export\./, 'the setting is not counted');
      assert.equal(v.stopsHeading, null);
      assert.equal(v.settings, 'Your settings: Evidence is hidden in the report. Its content stays saved.Change');
      assert.deepEqual(v.actions, ['Go to finding', 'Go to finding', 'Change']);
      await b.evaluate("[...document.querySelectorAll('.warnings button.go')].find((e) => e.textContent === 'Change').click()");
      assert.ok(await b.waitFor("/Sections & scoring/.test(document.querySelector('h1')?.textContent || '')", 10000), 'Change opens Sections & scoring');
    });
    await t.test('CVSS hidden and one finding in another version: only the CSV is stopped', async () => {
      await b.navigate(pathToFileURL(dist).href);
      assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
      await b.setFile('[data-testid=open-input]', file);
      assert.ok(await b.waitFor('window.__fieldnote.snapshot().findings.length === 8', 60000));
      await check();
      const v = await b.evaluate(VIEW);
      assert.equal(v.heading, 'Some exports are stopped', 'not "Cannot export yet": Word, PDF and Markdown still work');
      assert.equal(v.stopsHeading, 'Stops an export');
      assert.deepEqual(v.stops, ['Stops: CSV']);
      assert.equal(v.sub, '1 stops an export. Word, PDF and Markdown are still available.');
      assert.equal(await b.evaluate("document.querySelector('[data-testid=check-review-heading]')"), null, 'no second heading when nothing else is listed');
    });
    assert.deepEqual(b.errors, [], 'page errors or CSP violations');
  } finally { await b.close(); }
});
