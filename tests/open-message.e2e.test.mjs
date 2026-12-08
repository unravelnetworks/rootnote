// Opening a file that breaks a limit says, in the user's words, which finding and section, that
// the current work is untouched, and what to do (owner report 6 Dec; maturity review 255).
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
const f = p.findings[2];
f.details.push(...[1, 2, 3].map((n) => ({ id: `Blong${n}`, type: 'text', format: 'code', text: 'x'.repeat(19000) })));
const file = join(mkdtempSync(join(tmpdir(), 'rootnote-openmsg-')), 'over-limit.rootnote.json');
writeFileSync(file, JSON.stringify(p));

for (const [engine, port] of [['chrome', 9599], ['firefox', 9699]]) test(`an over-limit file is refused in plain words in ${engine}`, { skip: !installed(engine) && `${engine} not installed`, timeout: 120000 }, async () => {
  assert.ok(existsSync(dist), 'run npm run build first');
  const b = await launch(engine, port);
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await b.evaluate("document.querySelector('[data-testid=start-sample]').click()");
    assert.ok(await b.waitFor('window.__fieldnote.snapshot().findings.length === 8', 60000));
    await b.setFile('[data-testid=open-input]', file);
    assert.ok(await b.waitFor("/did not open/.test(document.querySelector('.status').textContent)", 30000));
    const msg = await b.evaluate("document.querySelector('.status').textContent");
    assert.match(msg, /^Rootnote did not open "over-limit\.rootnote\.json"\. Your current work is untouched\. /);
    assert.match(msg, new RegExp(`Finding 3 "${f.title.slice(0, 20)}[^"]*", Additional details: text blocks total [0-9,]+ characters; the limit is 20,000`));
    assert.match(msg, /What to do: shorten that text/);
    assert.doesNotMatch(msg, /findings\[|project\.|\.details:/, 'no technical paths');
    assert.equal(await b.evaluate('window.__fieldnote.snapshot().findings.length'), 8, 'the open work is untouched');
    assert.deepEqual(b.errors, [], 'page errors or CSP violations');
  } finally { await b.close(); }
});
