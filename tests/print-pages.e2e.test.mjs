// Print / save as PDF gives exactly the preview's pages: no blank sheet after the last one (the
// on-screen sideways scroll reserved a scrollbar strip below the last page; found 8 Dec).
// Chrome only: it prints through the DevTools protocol.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { launch, installed } = require('./harness/driver.cjs');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const dist = here('../dist/rootnote.html');

test('printing gives the preview pages and no blank last sheet', { skip: !installed('chrome') && 'chrome not installed', timeout: 180000 }, async () => {
  assert.ok(existsSync(dist), 'run npm run build first');
  const b = await launch('chrome', 9597);
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await b.setFile('[data-testid=open-input]', here('../release-template/sample-project.rootnote.json'));
    assert.ok(await b.waitFor('window.__fieldnote.snapshot().findings.length === 8', 60000));
    await b.evaluate("[...document.querySelectorAll('.navitem')].find((e) => e.textContent.trim().startsWith('Preview')).click()");
    assert.ok(await b.waitFor("!!document.querySelector('[data-testid=preview] h1.pv-finding')", 60000));
    const pages = await b.evaluate("document.querySelectorAll('[data-testid=preview] .pv-page').length");
    await b.send('Emulation.setEmulatedMedia', { media: 'print' });
    const pdf = Buffer.from((await b.send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true })).data, 'base64');
    const printed = pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g).length;
    assert.ok(pages > 20, 'the sample previews in full');
    assert.equal(printed, pages, 'one printed sheet per preview page');
    assert.deepEqual(b.errors, [], 'page errors or CSP violations');
  } finally { await b.close(); }
});
