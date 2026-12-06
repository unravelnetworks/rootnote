// Engagements rows (253): the file's date has a time, so same-day files can be told apart, and a
// row says nothing about a file in this version's format but labels an older, newer or unknown
// recorded format. The label is only what the file records: Open stays and runs the full checks.
// The files differ only in their recorded format, so this checks the labels, not conversion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { launch, installed } = require('./harness/driver.cjs');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const dist = here('../dist/rootnote.html');
const sample = JSON.parse(readFileSync(here('../release-template/sample-project.rootnote.json'), 'utf8'));
const files = {
  'current.rootnote.json': JSON.stringify(sample),
  'older.rootnote.json': JSON.stringify({ ...sample, schemaVersion: 8 }),
  'newer.rootnote.json': JSON.stringify({ ...sample, schemaVersion: 11 }),
  'unmarked.rootnote.json': JSON.stringify({ ...sample, format: 'something-else' }),
};

// An in-memory folder with the interface the folder dialog hands over (see engagements.e2e).
const FAKE_FS = `(() => {
  const file = (name, data) => ({ kind: 'file', name, data,
    async getFile() { return new File([this.data], this.name, { lastModified: 1765049616000 }); } });
  const dir = (name) => ({ kind: 'directory', name, children: new Map(), async *values() { yield* this.children.values(); } });
  const root = dir('Engagements'), c = dir('Brightwater Logistics'), e = dir('2026-12 Formats');
  root.children.set(c.name, c); c.children.set(e.name, e);
  for (const [n, d] of Object.entries(window.__files)) e.children.set(n, file(n, d));
  window.__root = root;
})()`;

for (const [engine, port] of [['chrome', 9589], ['firefox', 9689]]) test(`engagement rows show time and format in ${engine}`, { skip: !installed(engine) && `${engine} not installed`, timeout: 120000 }, async () => {
  assert.ok(existsSync(dist), 'run npm run build first');
  const b = await launch(engine, port);
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await b.evaluate(`window.__files = ${JSON.stringify(files)}; 0`);
    await b.evaluate(FAKE_FS);
    await b.evaluate("document.querySelector('[data-testid=start-engagements]').click()");
    await b.evaluate('window.__fieldnote.useEngagementsFolder(window.__root)');
    assert.ok(await b.waitFor("document.querySelectorAll('.eng-project').length === 4 && [...document.querySelectorAll('.eng-project')].every((r) => !/Not read yet/.test(r.textContent))", 15000));
    const rows = await b.evaluate(`Object.fromEntries([...document.querySelectorAll('.eng-project')].map((r) => {
      const hint = r.querySelector('.eng-info > .hint'), chip = r.querySelector('[data-testid=eng-format]');
      return [hint.textContent.split(' · ')[0], { hint: hint.textContent, chip: chip ? chip.textContent : null, title: chip ? chip.title : null, open: !!r.querySelector('[data-testid=eng-open]') }];
    }))`);
    assert.equal(rows['current.rootnote.json'].chip, null, 'nothing on a row in the current format');
    assert.equal(rows['older.rootnote.json'].chip, 'Older format 8');
    assert.match(rows['older.rootnote.json'].title, /^Project format 8, as recorded in the file\./);
    assert.equal(rows['newer.rootnote.json'].chip, 'Newer format 11');
    assert.equal(rows['unmarked.rootnote.json'].chip, 'Format unknown');
    for (const [name, r] of Object.entries(rows)) {
      assert.ok(r.open, `${name} keeps Open`);
      assert.match(r.hint, /\d{1,2}[:.]\d{2}[:.]\d{2}/, `${name} shows a time`);
    }
    assert.deepEqual(b.errors, [], 'page errors or CSP violations');
    assert.deepEqual(b.requests, [], 'network requests');
  } finally { await b.close(); }
});
