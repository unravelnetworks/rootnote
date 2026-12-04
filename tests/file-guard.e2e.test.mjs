// Save never silently replaces a project file that changed on disk: Cancel, Save a copy or
// Reload from disk. Also the hint on returning to the tab, and opening a file whose counters
// are behind its ids as a repaired copy that is never written back over the original.
// The engagement folder is an in-memory stand-in with the interface the folder dialog hands
// over (as in engagements.e2e); another program's write is simulated by changing its bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { launch, installed } = require('./harness/driver.cjs');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const dist = here('../dist/rootnote.html');
const sampleText = readFileSync(here('../release-template/sample-project.rootnote.json'), 'utf8');
const snap = 'window.__fieldnote.snapshot()';

const sample = JSON.parse(sampleText);
const hf = Math.max(...sample.findings.map((f) => Number(f.id.slice(2))));
const behind = JSON.stringify({ ...sample, project: { ...sample.project, nextFindingNumber: hf } }, null, 2);

const FAKE_FS = `(() => {
  const file = (name, data) => ({ kind: 'file', name, data, modified: 1761000000000, gone: false,
    async isSameEntry(o) { return o === this || o?.__of === this; },
    async getFile() { if (window.__readGate) await window.__readGate; if (this.failRead) { this.failRead = false; throw new DOMException('busy', 'NotReadableError'); } if (this.gone) throw new DOMException('missing', 'NotFoundError'); return new File([this.data], this.name, { lastModified: this.modified }); },
    async queryPermission() { return window.__ask ? 'prompt' : 'granted'; },
    requestPermission() { return new Promise((r) => { window.__answer = r; }); },
    async createWritable() { window.__writables = (window.__writables || 0) + 1; const self = this, parts = []; return { async write(b) { parts.push(b); }, async close() { self.data = new Blob(parts); self.modified += 1000; window.__writes = (window.__writes || 0) + 1; if (window.__failAfterClose) { window.__failAfterClose = false; self.failRead = true; } if (window.__afterClose) { self.data = window.__afterClose; self.modified += 1000; window.__afterClose = null; } }, async abort() {} }; } });
  const dir = (name) => ({ kind: 'directory', name, children: new Map(),
    async *values() { yield* this.children.values(); },
    async getDirectoryHandle(n, o = {}) { if (!this.children.has(n)) { if (!o.create) throw new DOMException('missing', 'NotFoundError'); this.children.set(n, dir(n)); } return this.children.get(n); },
    async getFileHandle(n, o = {}) { if (!this.children.has(n)) { if (!o.create) throw new DOMException('missing', 'NotFoundError'); this.children.set(n, file(n, '')); } return this.children.get(n); } });
  const root = dir('Engagements');
  const put = (path, data) => { let d = root; const parts = path.split('/'); for (const p of parts.slice(0, -1)) { if (!d.children.has(p)) d.children.set(p, dir(p)); d = d.children.get(p); } const f = file(parts.at(-1), data); d.children.set(parts.at(-1), f); return f; };
  window.__portal = put('Brightwater Logistics/2026-10 Customer portal/customer-portal.rootnote.json', window.__sample);
  window.__behind = put('Acme Bank/2026-11 Mobile API/mobile.rootnote.json', window.__behindText);
  window.__copy = file('copy.rootnote.json', '');
  window.__pickerReturns = window.__copy;
  window.__picks = 0;
  window.showSaveFilePicker = async () => { window.__picks++; if (window.__pickGate) await window.__pickGate; return window.__pickerReturns; };
  // Another handle object for the same file (as a second save dialog or folder walk returns).
  window.__alias = (f) => { const a = { kind: 'file', name: f.name, __of: f, getFile: () => f.getFile(), queryPermission: () => f.queryPermission(), requestPermission: () => f.requestPermission(), createWritable: () => f.createWritable(), async isSameEntry(o) { return o === f || o === a; } }; return a; };
  // A handle whose identity the browser cannot tell.
  window.__unknown = (f) => ({ ...window.__alias(f), async isSameEntry() { throw new DOMException('cannot tell', 'NotAllowedError'); } });
  // Pause a step until window.__release() is called.
  window.__pause = (key) => { window[key] = new Promise((r) => { window.__release = () => { window[key] = null; r(); }; }); };
  // Pause SHA-256 (the open fingerprint) the same way.
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  crypto.subtle.digest = async (...a) => { if (window.__digestGate) await window.__digestGate; return digest(...a); };
  window.__root = root;
  window.__text = async (f) => await new Blob([f.data]).text();
  // Another program rewrites the file (new modification time).
  window.__external = (f, text) => { f.data = text; f.modified += 5000; };
})()`;

const OPEN_PORTAL = 'document.querySelector(\'[data-engagement="2026-10 Customer portal"] [data-testid=eng-open]\')';
const titleOf = (f) => `JSON.parse(await window.__text(${f})).project.title`;

test('file-changed guard in chrome', { skip: !installed('chrome') && 'chrome not installed', timeout: 240000 }, async (t) => {
  assert.ok(existsSync(dist), 'run npm run build first');
  const b = await launch('chrome', 9593, { savePicker: true }); // keeps Save as in the menu; the picker itself is replaced below
  const ev = (js) => b.evaluate(js);
  const setTitle = (v) => ev(`(() => { window.__fieldnote; const go = [...document.querySelectorAll('.navitem')].find((x) => x.textContent.includes('Details')); go.click(); const i = document.querySelector('[data-testid=title]'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const save = () => ev("document.querySelector('[data-testid=save]').click()");
  const dialogText = "document.querySelector('dialog.confirm')?.textContent || ''";
  const choose = (v) => ev(`document.querySelector('dialog.confirm [data-choice=${v}]').click()`);
  const cancel = () => ev("document.querySelector('dialog.confirm button.secondary').click()");
  const statusText = "document.querySelector('.status').textContent";
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await ev(`window.__sample = ${JSON.stringify(sampleText)}; window.__behindText = ${JSON.stringify(behind)}; 0`);
    await ev(FAKE_FS);
    await ev("document.querySelector('[data-testid=start-engagements]').click()");
    assert.ok(await b.waitFor("!!document.querySelector('[data-testid=engagements]')"));
    await ev('window.__fieldnote.useEngagementsFolder(window.__root)');
    assert.ok(await b.waitFor("document.querySelectorAll('[data-testid=customer]').length === 2", 10000));
    await ev("document.querySelector('[data-engagement=\"2026-10 Customer portal\"] [data-testid=eng-open]').click()");
    assert.ok(await b.waitFor(`${snap}.findings.length === 8`, 30000));

    await t.test('an ordinary Save after opening and after its own save is not mistaken for a change', async () => {
      await setTitle('Portal v2');
      await save();
      assert.ok(await b.waitFor('window.__writes === 1', 10000));
      await setTitle('Portal v3');
      await save();
      assert.ok(await b.waitFor('window.__writes === 2', 10000));
      assert.equal(await ev(`(async () => ${titleOf('window.__portal')})()`), 'Portal v3');
      assert.equal(await ev("!!document.querySelector('dialog.confirm')"), false);
    });

    await t.test('a change that keeps both the size and the date is found by the content check', async () => {
      const before = await ev('(async () => { const f = await window.__portal.getFile(); return { size: f.size, modified: f.lastModified, text: await f.text() }; })()');
      assert.match(before.text, /Portal v3/);
      // Same length, same modification time, different bytes.
      await ev(`window.__portal.data = ${JSON.stringify(before.text.replace('Portal v3', 'Portal v9'))}`);
      const after = await ev('(async () => { const f = await window.__portal.getFile(); return { size: f.size, modified: f.lastModified }; })()');
      assert.deepEqual(after, { size: before.size, modified: before.modified });
      await setTitle('Portal v4');
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      assert.equal(await ev('window.__writes'), 2);
      await cancel();
    });

    await t.test('Save as onto the same file under another handle is checked too', async () => {
      await ev('window.__pickerReturns = window.__alias(window.__portal)');
      await ev("document.querySelector('[data-testid=save-as]').click()");
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      assert.equal(await ev('window.__writes'), 2);
      await cancel();
    });

    await t.test('when the browser cannot tell whether the destination is the project file, nothing is written', async () => {
      const opened = await ev('window.__writables');
      await ev('window.__pickerReturns = window.__unknown(window.__portal)');
      await ev("document.querySelector('[data-testid=save-as]').click()");
      assert.ok(await b.waitFor(`/could not tell whether/.test(${dialogText})`, 10000));
      assert.equal(await ev('window.__writables'), opened, 'no file was opened for writing');
      await cancel();
      await ev('window.__pickerReturns = window.__copy');
    });

    await t.test('a second Save while the question is open does not start another', async () => {
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      await save();
      assert.ok(await b.waitFor(`/Answer the question about the changed project file first/.test(${statusText})`, 5000));
      assert.equal(await ev("document.querySelectorAll('dialog.confirm').length"), 1);
      await cancel();
    });

    await t.test('an edit made while the copy location is chosen is not saved under the old question', async () => {
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      await ev("window.__pause('__pickGate')");
      await choose('copy');
      await setTitle('Edited during the picker');
      await ev('window.__release()');
      assert.ok(await b.waitFor(`/changed while you were choosing/.test(${statusText})`, 10000));
      assert.equal(await ev('window.__writes'), 2);
    });

    await t.test('a copy whose destination identity is unknown is refused', async () => {
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      await ev('window.__pickerReturns = window.__unknown(window.__copy)');
      await choose('copy');
      assert.ok(await b.waitFor(`/could not tell whether that is/.test(${statusText})`, 10000));
      assert.equal(await ev('window.__writes'), 2);
      await ev('window.__pickerReturns = window.__copy');
      await setTitle('My edit');
    });

    await t.test('after another program changes the file, Save writes nothing and asks; Cancel keeps both', async () => {
      await ev(`window.__external(window.__portal, ${JSON.stringify(variantTitle('Changed by a script'))})`);
      await setTitle('My edit');
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      assert.equal(await ev('window.__writes'), 2);
      await cancel();
      assert.ok(await b.waitFor(`/Not saved/.test(${statusText})`, 5000));
      assert.equal(await ev(`(async () => ${titleOf('window.__portal')})()`), 'Changed by a script');
      assert.equal(await ev(`${snap}.project.title`), 'My edit');
      assert.equal(await ev('window.__fieldnote.isDirty()'), true);
    });

    await t.test('Save a copy writes another file and leaves the changed one alone', async () => {
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      await choose('copy');
      assert.ok(await b.waitFor('window.__writes === 3', 10000));
      assert.equal(await ev(`(async () => ${titleOf('window.__copy')})()`), 'My edit');
      assert.equal(await ev(`(async () => ${titleOf('window.__portal')})()`), 'Changed by a script');
    });

    await t.test('the copy cannot be the file that changed', async () => {
      // Back to the original: reload it, change it outside, then pick it as the "copy".
      await ev("window.__pickerReturns = window.__portal");
      await ev(`window.__external(window.__copy, ${JSON.stringify(variantTitle('Copy changed outside'))})`);
      await setTitle('Another edit');
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      await ev("window.__pickerReturns = window.__copy");
      await choose('copy');
      assert.ok(await b.waitFor(`/the file that changed on disk/.test(${statusText})`, 10000));
      assert.equal(await ev('window.__writes'), 3);
    });

    await t.test('Reload from disk asks before discarding, then opens the file as it is now', async () => {
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      await choose('reload');
      assert.ok(await b.waitFor(`/Discard your unsaved changes/.test(${dialogText})`, 5000));
      await ev("document.querySelector('dialog.confirm [data-confirm]').click()");
      assert.ok(await b.waitFor(`${snap}.project.title === 'Copy changed outside'`, 20000));
      // Reloaded and bound again: the next Save writes without asking.
      await setTitle('After reload');
      await save();
      assert.ok(await b.waitFor('window.__writes === 4', 10000));
      assert.equal(await ev(`(async () => ${titleOf('window.__copy')})()`), 'After reload');
    });

    await t.test('a change made while the browser asks for permission is still caught before writing', async () => {
      await ev('window.__ask = true; window.__answer = null');
      await setTitle('During the prompt');
      await save();
      assert.ok(await b.waitFor('typeof window.__answer === "function"', 10000));
      await ev(`window.__external(window.__copy, ${JSON.stringify(variantTitle('Written during the prompt'))})`);
      await ev("window.__ask = false; window.__answer('granted')");
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      assert.equal(await ev('window.__writes'), 4);
      assert.equal(await ev(`(async () => ${titleOf('window.__copy')})()`), 'Written during the prompt');
      await choose('reload');
      assert.ok(await b.waitFor(`/Discard your unsaved changes/.test(${dialogText})`, 5000));
      await ev("document.querySelector('dialog.confirm [data-confirm]').click()");
      assert.ok(await b.waitFor(`${snap}.project.title === 'Written during the prompt'`, 20000));
    });

    await t.test('a file that cannot be read is not written; no Reload is offered', async () => {
      await ev('window.__copy.gone = true');
      await setTitle('While missing');
      await save();
      assert.ok(await b.waitFor(`/could not be read/.test(${dialogText})`, 10000));
      assert.equal(await ev("!!document.querySelector('dialog.confirm [data-choice=reload]')"), false);
      await cancel();
      assert.equal(await ev('window.__writes'), 4);
      await ev('window.__copy.gone = false');
    });

    await t.test('returning to the tab after a change shows a hint with Reload', async () => {
      await ev(`window.__external(window.__copy, ${JSON.stringify(variantTitle('Changed again'))})`);
      await ev("window.dispatchEvent(new Event('focus'))");
      assert.ok(await b.waitFor("!document.querySelector('[data-testid=disk-note]').hidden", 5000));
      assert.match(await ev("document.querySelector('[data-testid=disk-text]').textContent"), /may have changed on disk/);
      await ev("document.querySelector('[data-testid=disk-dismiss]').click()");
      await ev("window.dispatchEvent(new Event('focus'))");
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(await ev("document.querySelector('[data-testid=disk-note]').hidden"), true, 'the same change is not announced twice');
    });

    await t.test('a save whose file cannot be read back afterwards still counts, and the next Save is still checked', async () => {
      // Start from the file as it is now (the previous step changed it outside Rootnote).
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      await choose('reload');
      if (await b.waitFor(`/Discard your unsaved changes/.test(${dialogText})`, 3000)) await ev("document.querySelector('dialog.confirm [data-confirm]').click()");
      assert.ok(await b.waitFor(`${snap}.project.title === 'Changed again'`, 20000));
      await setTitle('Read fails after this save');
      const w = await ev('window.__writes');
      await ev('window.__failAfterClose = true');
      await save();
      assert.ok(await b.waitFor(`window.__writes === ${w + 1}`, 10000));
      assert.ok(await b.waitFor(`/^Saved/.test(${statusText})`, 10000));
      await setTitle('Next save');
      await save();
      assert.ok(await b.waitFor(`window.__writes === ${w + 2}`, 10000));
      assert.equal(await ev("!!document.querySelector('dialog.confirm')"), false);
    });

    await t.test('a program that rewrites the file right after a save is caught at the next Save', async () => {
      const w = await ev('window.__writes');
      await ev(`window.__afterClose = ${JSON.stringify(variantTitle('Rewritten right after the save'))}`);
      await setTitle('Saved just before the rewrite');
      await save();
      assert.ok(await b.waitFor(`window.__writes === ${w + 1}`, 10000));
      await setTitle('Next edit');
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      assert.equal(await ev('window.__writes'), w + 1);
      await cancel();
    });

    await t.test('an edit made while Reload reads the file is asked about, not discarded', async () => {
      await ev(`window.__external(window.__copy, ${JSON.stringify(variantTitle('Reload me'))})`);
      await setTitle('Before reload');
      await save();
      assert.ok(await b.waitFor(`/changed on disk/.test(${dialogText})`, 10000));
      await choose('reload');
      assert.ok(await b.waitFor(`/Discard your unsaved changes/.test(${dialogText})`, 5000));
      await ev("window.__pause('__readGate')");
      await ev("document.querySelector('dialog.confirm [data-confirm]').click()");
      await setTitle('Typed during the read');
      await ev('window.__release()');
      assert.ok(await b.waitFor(`/You changed the project while/.test(${dialogText})`, 10000));
      await cancel();
      assert.equal(await ev(`${snap}.project.title`), 'Typed during the read');
    });

    await t.test('an edit made while an opened file is fingerprinted is asked about, not discarded', async () => {
      await ev("[...document.querySelectorAll('.navitem')].find((x) => x.textContent.includes('Engagements')).click()");
      assert.ok(await b.waitFor(`!!${OPEN_PORTAL}`, 10000));
      await ev("window.__pause('__digestGate')");
      await ev(`${OPEN_PORTAL}.click()`);
      if (await b.waitFor(`/Unsaved changes will be lost/.test(${dialogText})`, 3000)) await ev("document.querySelector('dialog.confirm [data-confirm]').click()");
      await new Promise((r) => setTimeout(r, 300));
      await setTitle('Typed during fingerprint');
      await ev('window.__release()');
      assert.ok(await b.waitFor(`/You changed the project while/.test(${dialogText})`, 10000));
      await cancel();
      assert.equal(await ev(`${snap}.project.title`), 'Typed during fingerprint');
    });

    await t.test('counters behind the ids: a repaired copy opens, unsaved, never written over the original', async () => {
      await ev("[...document.querySelectorAll('.navitem')].find((x) => x.textContent.includes('Engagements')).click()");
      assert.ok(await b.waitFor("!!document.querySelector('[data-engagement=\"2026-11 Mobile API\"] [data-testid=eng-open]')", 10000));
      await ev("document.querySelector('[data-engagement=\"2026-11 Mobile API\"] [data-testid=eng-open]').click()");
      if (await b.waitFor(`/Unsaved changes will be lost/.test(${dialogText})`, 3000)) await ev("document.querySelector('dialog.confirm [data-confirm]').click()");
      assert.ok(await b.waitFor(`/counters behind its own ids/.test(${dialogText})`, 20000));
      assert.match(await ev(dialogText), new RegExp(`is ${hf}, but the highest finding id is ${hf}\\. It must be ${hf + 1} or higher`));
      await choose('repair');
      assert.ok(await b.waitFor(`/repaired copy/.test(${statusText})`, 30000));
      assert.equal(await ev(`${snap}.project.nextFindingNumber`), hf + 1);
      assert.equal(await ev(`${snap}.project.title`), sample.project.title);
      assert.equal(await ev('window.__fieldnote.isDirty()'), true);
      const writes = await ev('window.__writes');
      const picks = await ev('window.__picks');
      await save();
      assert.ok(await b.waitFor(`window.__picks === ${picks + 1}`, 10000), 'Save asks where to save the copy');
      assert.ok(await b.waitFor(`window.__writes === ${writes + 1}`, 10000));
      assert.equal(await ev('window.__text(window.__behind)'), behind, 'the original file is unchanged');
    });
  } finally {
    await b.close();
  }
});

function variantTitle(title) {
  return JSON.stringify({ ...sample, project: { ...sample.project, title } }, null, 2);
}
