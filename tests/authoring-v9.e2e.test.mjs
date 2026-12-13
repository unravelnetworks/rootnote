// Schema 9 in the app: your own finding sections (added from a preset or blank, renamed with
// their layout row, written per finding, deleted with the number of findings holding text and
// one Undo), the Formatted option on finding fields and report prose, the preview of formatted
// text as text nodes, and the library notice for custom-section text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { launch, installed } = require('./harness/driver.cjs');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const dist = here('../dist/rootnote.html');
const snap = 'window.__fieldnote.snapshot()';
const nav = (label) => `[...document.querySelectorAll('.navitem')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)})).click()`;
const type = (sel, v) => `(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`;
const openFinding = (k) => `[...document.querySelectorAll('.navitem')].filter((x) => x.querySelector('.fname'))[${k}].click()`;
const pick = (sel, v) => `(() => { const s = document.querySelector(${JSON.stringify(sel)}); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`;

for (const [engine, port] of [['chrome', 9597], ['firefox', 9697]]) test(`own finding sections and formatted text in ${engine}`, { skip: !installed(engine) && `${engine} not installed`, timeout: 240000 }, async (t) => {
  assert.ok(existsSync(dist), 'run npm run build first');
  const b = await launch(engine, port);
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await b.evaluate("document.querySelector('[data-testid=start-new]').click()");
    assert.ok(await b.waitFor(`${snap}.schemaVersion === 10 && ${snap}.findings.length === 0`));
    // Two findings to write in.
    for (let i = 0; i < 2; i++) {
      await b.evaluate("document.querySelector('[data-testid=add-finding]').click()");
      assert.ok(await b.waitFor(`${snap}.findings.length === ${i + 1}`));
    }

    let id;
    await t.test('a preset adds an enabled section at the end of the finding layout, its name ready to edit', async () => {
      await b.evaluate(nav('Sections & scoring'));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=finding-section-preset]')"));
      await b.evaluate("[...document.querySelectorAll('[data-testid=finding-section-preset]')].find((x) => x.textContent.includes('Result')).click()");
      const p = (await b.evaluate(snap)).project;
      assert.equal(p.findingCustomSections.length, 1);
      id = p.findingCustomSections[0].id;
      assert.equal(p.findingCustomSections[0].title, 'Result');
      assert.deepEqual(p.sections.finding.at(-1), { key: `fsec-${id}`, label: 'Result', enabled: true });
      assert.equal(await b.evaluate('document.activeElement?.dataset.key'), `fsec-${id}`);
      assert.deepEqual((await b.evaluate(snap)).findings.map((f) => f.sectionText), [{}, {}], 'nothing stored in findings yet');
    });

    await t.test('renaming in the list renames the section and its layout row together', async () => {
      await b.evaluate(type(`[data-testid=sections-finding] input[data-key="fsec-${id}"]`, 'Outcome'));
      const p = (await b.evaluate(snap)).project;
      assert.equal(p.findingCustomSections[0].title, 'Outcome');
      assert.equal(p.sections.finding.find((s) => s.key === `fsec-${id}`).label, 'Outcome');
    });

    await t.test('each finding writes its own text; Formatted renders bold and a list in the preview as text, not HTML', async () => {
      await b.evaluate(openFinding(0));
      assert.ok(await b.waitFor(`!!document.querySelector('[data-testid="custom-section-${id}"]')`, 10000));
      await b.evaluate(type(`[data-testid="custom-section-${id}"]`, '**Read** all invoices <b>x</b>\n- step one'));
      await b.evaluate(pick(`select[data-format="fsec-${id}"]`, 'rich'));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=rich-hint]')"));
      const f = (await b.evaluate(snap)).findings[0];
      assert.deepEqual(f.sectionText[id], { text: '**Read** all invoices <b>x</b>\n- step one', format: 'rich' });
      await b.evaluate(type('[data-testid=finding-title]', 'Invoice access'));
      await b.evaluate(nav('Preview'));
      assert.ok(await b.waitFor("[...document.querySelectorAll('.pv-body h2')].some((h) => h.textContent === 'Outcome')", 20000));
      const pv = await b.evaluate(`(() => { const h = [...document.querySelectorAll('.pv-body h2')].find((x) => x.textContent === 'Outcome');
        const p = h.nextElementSibling, list = p?.nextElementSibling;
        return { strong: p?.querySelector('strong')?.textContent, text: p?.textContent, tags: p?.querySelectorAll('b').length, item: list?.tagName + ':' + list?.textContent }; })()`);
      assert.deepEqual(pv, { strong: 'Read', text: 'Read all invoices <b>x</b>', tags: 0, item: 'UL:step one' });
    });

    await t.test('report prose can be Formatted; the stored text does not change when switching', async () => {
      await b.evaluate(nav('Details & cover'));
      assert.ok(await b.waitFor("!!document.querySelector('select[data-format=executiveSummary]')"));
      await b.evaluate(type('[data-testid=prose-executiveSummary] textarea', '2 * 3 and **high** risk'));
      await b.evaluate(pick('select[data-format=executiveSummary]', 'rich'));
      await b.evaluate(pick('select[data-format=executiveSummary]', 'plain'));
      await b.evaluate(pick('select[data-format=executiveSummary]', 'rich'));
      const p = (await b.evaluate(snap)).project;
      assert.equal(p.executiveSummary, '2 * 3 and **high** risk');
      assert.equal(p.reportFormats.executiveSummary, 'rich');
      assert.equal(await b.evaluate("[...document.querySelectorAll('select[data-format=executiveSummary] option')].map((o) => o.value).join()"), 'plain,rich', 'no Code for report prose');
    });

    await t.test('saving to the library says first that custom-section text is not kept', async () => {
      await b.evaluate(openFinding(0));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=save-to-library]')", 10000));
      await b.evaluate("document.querySelector('[data-testid=save-to-library]').click()");
      assert.ok(await b.waitFor("/This finding keeps all its text\\. The library copy will not include:.*\\(your own section\\)/.test(document.querySelector('dialog.confirm')?.textContent || '')", 10000));
      const libCount = "[...document.querySelectorAll('.navitem')].find((e) => e.textContent.startsWith('Finding library')).textContent.replace(/[^0-9]/g, '')";
      // Cancel saves nothing.
      await b.evaluate("document.querySelector('dialog.confirm button.secondary').click()");
      assert.ok(await b.waitFor("!document.querySelector('dialog.confirm')", 10000));
      assert.equal(await b.evaluate(libCount), '0');
      // Saved once, the next save offers Replace with the same list of what is left out; Cancel keeps one entry.
      await b.evaluate("document.querySelector('[data-testid=save-to-library]').click()");
      assert.ok(await b.waitFor("!!document.querySelector('dialog.confirm [data-confirm]')", 10000));
      await b.evaluate("document.querySelector('dialog.confirm [data-confirm]').click()");
      assert.ok(await b.waitFor(`${libCount} === '1'`, 10000));
      await b.evaluate("document.querySelector('[data-testid=save-to-library]').click()");
      assert.ok(await b.waitFor("/came from this finding\\. *This finding keeps all its text\\./.test(document.querySelector('dialog.confirm')?.textContent || '') && !!document.querySelector('dialog.confirm [data-choice=replace]')", 10000));
      assert.ok(await b.evaluate("document.querySelectorAll('dialog.confirm [data-testid=library-unkept] li').length >= 1"));
      await b.evaluate("document.querySelector('dialog.confirm button.secondary').click()");
      assert.ok(await b.waitFor("!document.querySelector('dialog.confirm')", 10000));
      assert.equal(await b.evaluate(libCount), '1');
    });

    await t.test('deleting the section names the findings holding text; Undo restores section, place and text', async () => {
      await b.evaluate(nav('Sections & scoring'));
      const before = await b.evaluate(snap);
      await b.evaluate("document.querySelector('[data-testid=finding-section-remove]').click()");
      assert.ok(await b.waitFor("/text in it/.test(document.querySelector('dialog.confirm')?.textContent || '') && /1 finding has/.test(document.querySelector('dialog.confirm').textContent)", 10000));
      await b.evaluate("document.querySelector('dialog.confirm [data-confirm]').click()");
      assert.ok(await b.waitFor(`${snap}.project.findingCustomSections.length === 0`, 10000));
      const gone = await b.evaluate(snap);
      assert.ok(!gone.project.sections.finding.some((s) => s.key === `fsec-${id}`));
      assert.deepEqual(gone.findings.map((f) => f.sectionText), [{}, {}]);
      await b.evaluate("document.querySelector('[data-testid=undo]').click()");
      assert.ok(await b.waitFor(`${snap}.project.findingCustomSections.length === 1`, 10000));
      const back = await b.evaluate(snap);
      assert.deepEqual(back.project.findingCustomSections, before.project.findingCustomSections);
      assert.deepEqual(back.project.sections.finding, before.project.sections.finding);
      assert.deepEqual(back.findings.map((f) => f.sectionText), before.findings.map((f) => f.sectionText));
    });

    await t.test('an edit while the delete question is open ends it: nothing is deleted (Codex 223 R1)', async () => {
      await b.evaluate(nav('Sections & scoring'));
      const before = await b.evaluate(snap);
      await b.evaluate("document.querySelector('[data-testid=finding-section-remove]').click()");
      assert.ok(await b.waitFor("!!document.querySelector('dialog.confirm')", 10000));
      // The project changes while the question is open (another view could do the same).
      await b.evaluate(type(`[data-testid=sections-finding] input[data-key="fsec-${id}"]`, 'Outcome 2'));
      await b.evaluate("document.querySelector('dialog.confirm [data-confirm]').click()");
      assert.ok(await b.waitFor("/was not deleted: the project changed/.test(document.querySelector('.status').textContent)", 10000));
      const after = await b.evaluate(snap);
      assert.equal(after.project.findingCustomSections.length, 1);
      assert.deepEqual(after.findings.map((f) => f.sectionText), before.findings.map((f) => f.sectionText));
    });

    await t.test("a finding's own sections hold 120,000 characters together; more is refused and the box keeps its text (Codex 223 R2)", async () => {
      for (let i = 0; i < 6; i++) await b.evaluate("document.querySelector('[data-testid=finding-section-add]').click()");
      const ids = (await b.evaluate(snap)).project.findingCustomSections.map((c) => c.id);
      assert.equal(ids.length, 7);
      await b.evaluate(openFinding(1));
      assert.ok(await b.waitFor(`!!document.querySelector('[data-testid="custom-section-${ids[6]}"]')`, 10000));
      for (const sid of ids.slice(0, 6)) await b.evaluate(type(`[data-testid="custom-section-${sid}"]`, 'x'.repeat(20000)));
      const f = (await b.evaluate(snap)).findings[1];
      assert.equal(Object.values(f.sectionText).reduce((n, v) => n + v.text.length, 0), 120000, 'exactly the limit is accepted');
      await b.evaluate(type(`[data-testid="custom-section-${ids[6]}"]`, 'y'));
      assert.ok(await b.waitFor("/own sections and their sub-sections can hold 120,000 characters together/.test(document.querySelector('.status').textContent)", 10000));
      assert.equal(await b.evaluate(`document.querySelector('[data-testid="custom-section-${ids[6]}"]').value`), '');
      assert.equal((await b.evaluate(snap)).findings[1].sectionText[ids[6]], undefined);
      // Shrinking is always possible.
      await b.evaluate(type(`[data-testid="custom-section-${ids[0]}"]`, 'short'));
      assert.equal((await b.evaluate(snap)).findings[1].sectionText[ids[0]].text, 'short');
    });
  } finally {
    await b.close();
  }
});
