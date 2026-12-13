// Schema 10 in the app: parts of sections (added, renamed, deleted with the number of
// findings holding text and one Undo), part boxes on the finding page and their per-section
// limit, starter text in new findings and "Fill empty boxes", "Copy layout from…" (no text
// copied) and "Move to section…" (format rules and Undo).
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
const pick = (sel, v) => `(() => { const s = document.querySelector(${JSON.stringify(sel)}); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`;
const openFinding = (k) => `[...document.querySelectorAll('.navitem')].filter((x) => x.querySelector('.fname'))[${k}].click()`;
const menu = (testid) => `(() => { const m = document.querySelector('[data-testid=finding-menu]'); m.open = true; m.querySelector('[data-testid=${testid}]').click(); })()`;

for (const [engine, port] of [['chrome', 9598], ['firefox', 9698]]) test(`parts, starter text, copy layout and move to section in ${engine}`, { skip: !installed(engine) && `${engine} not installed`, timeout: 300000 }, async (t) => {
  assert.ok(existsSync(dist), 'run npm run build first');
  const b = await launch(engine, port);
  const s = () => b.evaluate(snap);
  try {
    await b.navigate(pathToFileURL(dist).href);
    assert.ok(await b.waitFor("document.getElementById('app').dataset.ready === '1'"));
    await b.evaluate("document.querySelector('[data-testid=start-new]').click()");
    assert.ok(await b.waitFor(`${snap}.schemaVersion === 10 && ${snap}.findings.length === 0`));
    for (let i = 0; i < 2; i++) {
      await b.evaluate("document.querySelector('[data-testid=add-finding]').click()");
      assert.ok(await b.waitFor(`${snap}.findings.length === ${i + 1}`));
    }

    let ids;
    await t.test('a classic report shows one collapsed structure entry, no part presets and no structure menu items', async () => {
      await b.evaluate(nav('Sections & scoring'));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=disclose-structure]')"));
      assert.equal(await b.evaluate("document.querySelector('[data-testid=disclose-structure]').open"), false, 'collapsed until chosen');
      assert.equal(await b.evaluate("document.querySelectorAll('[data-testid=part-preset], [data-testid=finding-section-preset]').length > 0 && !!document.querySelector('[data-testid=part-preset]')"), false, 'no sub-section presets');
      await b.evaluate(openFinding(0));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=finding-menu]')", 10000));
      assert.equal(await b.evaluate("!!document.querySelector('[data-testid=finding-menu] [data-testid=copy-layout-open]')"), false, 'no Copy layout before the structure is used');
      const before = JSON.stringify(await s());
      await b.evaluate(nav('Sections & scoring'));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=disclose-structure]')"));
      await b.evaluate("document.querySelector('[data-testid=disclose-structure]').open = true");
      assert.equal(JSON.stringify(await s()), before, 'opening the entry changes nothing');
    });

    await t.test('Add a sub-section adds blank, uniquely named sub-sections; nothing is stored in findings yet', async () => {
      await b.evaluate("document.querySelector('[data-testid=disclose-parts-impact]').open = true");
      for (let i = 0; i < 3; i++) await b.evaluate("document.querySelector('[data-testid=disclose-parts-impact] [data-testid=part-add]').click()");
      let p = (await s()).project;
      assert.deepEqual(p.sectionParts.impact.map((x) => x.title), ['New sub-section', 'New sub-section 2', 'New sub-section 3']);
      ids = p.sectionParts.impact.map((x) => x.id);
      for (const id of ids) assert.match(id, /^P[0-9a-f]{23}$/);
      for (const [k, t] of ['Demonstrated impact', 'Potential impact', 'What was not confirmed'].entries()) await b.evaluate(type(`[data-testid="part-title-${ids[k]}"]`, t));
      p = (await s()).project;
      assert.deepEqual(p.sectionParts.impact.map((x) => x.title), ['Demonstrated impact', 'Potential impact', 'What was not confirmed']);
      assert.deepEqual((await s()).findings.map((f) => f.partText), [{}, {}]);
    });

    await t.test('renaming refuses a name another part of the section has', async () => {
      await b.evaluate(type(`[data-testid="part-title-${ids[2]}"]`, 'potential IMPACT'));
      assert.equal((await s()).project.sectionParts.impact[2].title, 'What was not confirmed');
      await b.evaluate(type(`[data-testid="part-title-${ids[2]}"]`, 'Not confirmed'));
      assert.equal((await s()).project.sectionParts.impact[2].title, 'Not confirmed');
    });

    await t.test('the finding page shows opening text and one box per part; each part keeps its own format', async () => {
      await b.evaluate(openFinding(0));
      assert.ok(await b.waitFor(`!!document.querySelector('[data-testid="part-${ids[0]}-text"]')`, 10000));
      assert.match(await b.evaluate("document.querySelector('[data-section=impact]').textContent"), /Opening text/);
      await b.evaluate(type(`[data-testid="part-${ids[0]}-text"]`, '### Proof\n- read **all** invoices'));
      await b.evaluate(pick(`select[data-format="part-${ids[0]}"]`, 'rich'));
      await b.evaluate(type(`[data-testid="part-${ids[1]}-text"]`, 'Could change payouts.'));
      const f = (await s()).findings[0];
      assert.deepEqual(f.partText.impact[ids[0]], { text: '### Proof\n- read **all** invoices', format: 'rich' });
      assert.deepEqual(f.partText.impact[ids[1]], { text: 'Could change payouts.', format: 'plain' });
      assert.ok(!(await b.evaluate("document.querySelector('[data-section=threat]').textContent")).includes('null'), 'no stray null');
    });

    await t.test('the preview prints part titles as sub-headings and formatted sub-headings one level lower', async () => {
      await b.evaluate(nav('Preview'));
      assert.ok(await b.waitFor("!!document.querySelector('.pv-body h3.pv-part')", 15000));
      const heads = await b.evaluate("[...document.querySelectorAll('.pv-body h3.pv-part, .pv-body h4.pv-sub')].map((h) => h.tagName + ':' + h.textContent)");
      assert.deepEqual(heads, ['H3:Demonstrated impact', 'H4:Proof', 'H3:Potential impact']);
      assert.equal(await b.evaluate("document.querySelectorAll('.pv-body b, .pv-body script').length"), 0, 'text nodes only');
    });

    await t.test("a section's own text and its parts share 20,000 characters", async () => {
      await b.evaluate(openFinding(0));
      assert.ok(await b.waitFor(`!!document.querySelector('[data-testid="part-${ids[2]}-text"]')`, 10000));
      await b.evaluate(type('[data-testid=impact]', 'x'.repeat(19900)));
      assert.equal((await s()).findings[0].impact.length, 19900);
      await b.evaluate(type(`[data-testid="part-${ids[2]}-text"]`, 'y'.repeat(100)));
      assert.equal((await s()).findings[0].partText.impact[ids[2]], undefined, 'refused: over the section limit');
      assert.ok(await b.waitFor("/and its sub-sections can hold 20,000 characters/.test(document.body.textContent)", 5000));
      await b.evaluate(type('[data-testid=impact]', 'Overall high.'));
    });

    await t.test('deleting a part with text asks, names the number of findings, and Undo restores everything', async () => {
      await b.evaluate(nav('Sections & scoring'));
      assert.ok(await b.waitFor(`!!document.querySelector('[data-testid="part-title-${ids[1]}"]')`, 10000));
      await b.evaluate(`document.querySelector('[data-testid="part-title-${ids[1]}"]').closest('li').querySelector('[data-testid=part-remove]').click()`);
      assert.ok(await b.waitFor("/1 finding has text in it/.test(document.querySelector('dialog.confirm')?.textContent || '')", 10000));
      await b.evaluate("document.querySelector('dialog.confirm [data-confirm]').click()");
      assert.ok(await b.waitFor(`${snap}.project.sectionParts.impact.length === 2`));
      assert.equal((await s()).findings[0].partText.impact[ids[1]], undefined);
      await b.evaluate("document.querySelector('[data-testid=undo]').click()");
      assert.ok(await b.waitFor(`${snap}.project.sectionParts.impact.length === 3`));
      const after = await s();
      assert.deepEqual(after.project.sectionParts.impact.map((x) => x.id), ids, 'same id, same place');
      assert.deepEqual(after.findings[0].partText.impact[ids[1]], { text: 'Could change payouts.', format: 'plain' });
    });

    await t.test('a stale delete is refused: an edit while the question is open cancels it', async () => {
      await b.evaluate(`document.querySelector('[data-testid="part-title-${ids[1]}"]').closest('li').querySelector('[data-testid=part-remove]').click()`);
      assert.ok(await b.waitFor("!!document.querySelector('dialog.confirm')", 10000));
      // An edit to the project while the question is open (a rename of another part).
      await b.evaluate(type(`[data-testid="part-title-${ids[0]}"]`, 'Shown impact'));
      assert.equal((await s()).project.sectionParts.impact[0].title, 'Shown impact');
      await b.evaluate("document.querySelector('dialog.confirm [data-confirm]').click()");
      assert.ok(await b.waitFor("/was not deleted: the project changed while the question was open/.test(document.body.textContent)", 10000));
      assert.equal((await s()).project.sectionParts.impact.length, 3, 'nothing deleted');
      await b.evaluate(type(`[data-testid="part-title-${ids[0]}"]`, 'Demonstrated impact'));
    });

    await t.test('the entry remembers a close within a project, and a New report starts closed (Codex 244)', async () => {
      await b.evaluate(nav('Sections & scoring'));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=disclose-structure]')"));
      assert.equal(await b.evaluate("document.querySelector('[data-testid=disclose-structure]').open"), true, 'open: this report uses the structure');
      await b.evaluate("(() => { const d = document.querySelector('[data-testid=disclose-structure]'); d.open = false; d.dispatchEvent(new Event('toggle')); })()");
      await b.evaluate(openFinding(0));
      await b.evaluate(nav('Sections & scoring'));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=disclose-structure]')"));
      assert.equal(await b.evaluate("document.querySelector('[data-testid=disclose-structure]').open"), false, 'a close stands across redraws');
      await b.evaluate("(() => { const d = document.querySelector('[data-testid=disclose-structure]'); d.open = true; d.dispatchEvent(new Event('toggle')); })()");
    });

    await t.test('starter text: saved per section and part, used by a new blank finding only', async () => {
      await b.evaluate("document.querySelector('[data-testid=disclose-parts-impact]').open = true");
      await b.evaluate(type('[data-testid=starter-impact-text]', 'In one sentence: [[gain]].'));
      await b.evaluate(type(`[data-testid="starter-${ids[0]}-text"]`, '- [[what you showed]]'));
      await b.evaluate(pick(`select[data-format="starter-${ids[0]}"]`, 'rich'));
      const p = (await s()).project;
      assert.deepEqual(p.sectionTemplates.impact, { opening: { text: 'In one sentence: [[gain]].', format: 'plain' }, parts: { [ids[0]]: { text: '- [[what you showed]]', format: 'rich' } } });
      assert.deepEqual((await s()).findings[1].partText, {}, 'existing findings unchanged');
      await b.evaluate("document.querySelector('[data-testid=add-finding]').click()");
      assert.ok(await b.waitFor(`${snap}.findings.length === 3`));
      const f = (await s()).findings[2];
      assert.equal(f.impact, 'In one sentence: [[gain]].');
      assert.deepEqual(f.partText.impact, { [ids[0]]: { text: '- [[what you showed]]', format: 'rich' } });
    });

    await t.test('Fill empty boxes fills only empty boxes, never whitespace-only code, with one Undo', async () => {
      await b.evaluate(openFinding(1));
      assert.ok(await b.waitFor(`!!document.querySelector('[data-testid="part-${ids[0]}-text"]')`, 10000));
      await b.evaluate(pick(`select[data-format="part-${ids[0]}"]`, 'code'));
      await b.evaluate(type(`[data-testid="part-${ids[0]}-text"]`, '   '));
      const before = (await s()).findings[1];
      await b.evaluate(menu('fill-starter'));
      assert.ok(await b.waitFor(`${snap}.findings[1].impact === 'In one sentence: [[gain]].'`, 10000));
      assert.deepEqual((await s()).findings[1].partText.impact[ids[0]], { text: '   ', format: 'code' }, 'whitespace code kept');
      await b.evaluate("document.querySelector('[data-testid=undo]').click()");
      assert.ok(await b.waitFor(`${snap}.findings[1].impact === ''`, 10000));
      assert.deepEqual((await s()).findings[1].partText, before.partText);
    });

    await t.test('Copy layout copies empty blocks only: no text, heading or screenshot', async () => {
      // Finding 1 gets blocks with confidential-looking text; finding 3 copies its layout.
      await b.evaluate(openFinding(0));
      assert.ok(await b.waitFor("!!document.querySelector('[data-section=details] textarea')", 10000));
      await b.evaluate(type('[data-section=details] textarea', '### Client ACME host db01\nsecret step'));
      assert.ok(await b.waitFor(`${snap}.findings[0].details.length === 1`));
      await b.evaluate(openFinding(2));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=finding-menu]')", 10000));
      await b.evaluate(menu('copy-layout-open'));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=copy-layout-confirm]')", 10000));
      await b.evaluate("document.querySelector('[data-testid=copy-layout-confirm]').click()");
      assert.ok(await b.waitFor(`(${snap}.findings[2].details || []).length === 1`, 10000));
      const blocks = (await s()).findings[2].details;
      assert.equal(blocks[0].text, '');
      assert.equal(blocks[0].format, (await s()).findings[0].details[0].format);
      assert.notEqual(blocks[0].id, (await s()).findings[0].details[0].id);
      assert.ok(!JSON.stringify(blocks).includes('ACME'));
    });

    await t.test('Fill with nothing to fill changes nothing and keeps the previous Undo (Codex 239)', async () => {
      // Finding 3 has its starter text already; removing its block (now with text) offers Undo.
      await b.evaluate(openFinding(2));
      assert.ok(await b.waitFor("!!document.querySelector('[data-section=details] [data-testid=block-menu]')", 10000));
      await b.evaluate(type('[data-section=details] [data-block] textarea', 'a step'));
      await b.evaluate("(() => { const m = document.querySelector('[data-section=details] [data-testid=block-menu]'); m.open = true; m.querySelector('.danger-item').click(); })()");
      assert.ok(await b.waitFor(`(${snap}.findings[2].details || []).length === 0`, 10000));
      assert.ok(await b.waitFor("!document.querySelector('[data-testid=undo-bar]').hidden", 10000));
      const before = JSON.stringify(await s());
      await b.evaluate(menu('fill-starter'));
      assert.ok(await b.waitFor("/No empty box here has starting text/.test(document.body.textContent)", 10000));
      assert.equal(JSON.stringify(await s()), before, 'nothing changed');
      assert.equal(await b.evaluate("document.querySelector('[data-testid=undo-bar]').hidden"), false, 'the earlier Undo is still offered');
      await b.evaluate("document.querySelector('[data-testid=undo]').click()");
      assert.ok(await b.waitFor(`(${snap}.findings[2].details || []).length === 1`, 10000));
    });

    await t.test('Move to section: into an empty part takes the block format; mixed formats are refused; Undo puts the block back', async () => {
      await b.evaluate(openFinding(0));
      assert.ok(await b.waitFor("!!document.querySelector('[data-section=details] [data-testid=block-menu]')", 10000));
      const block = (await s()).findings[0].details[0];
      const open = () => b.evaluate("(() => { const m = document.querySelector('[data-section=details] [data-testid=block-menu]'); m.open = true; m.querySelector('[data-testid=move-section-open]').click(); })()");
      // Into "Not confirmed" (empty): the move takes the block's plain format.
      await open();
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=move-section-select]')", 10000));
      const value = await b.evaluate("[...document.querySelector('[data-testid=move-section-select]').options].find((o) => o.textContent.startsWith('Impact › Not confirmed')).value");
      await b.evaluate(pick('[data-testid=move-section-select]', value));
      await b.evaluate("document.querySelector('[data-testid=move-section-confirm]').click()");
      assert.ok(await b.waitFor(`(${snap}.findings[0].details || []).length === 0`, 10000));
      assert.deepEqual((await s()).findings[0].partText.impact[ids[2]], { text: block.text, format: 'plain' });
      await b.evaluate("document.querySelector('[data-testid=undo]').click()");
      assert.ok(await b.waitFor(`(${snap}.findings[0].details || []).length === 1`, 10000));
      assert.deepEqual((await s()).findings[0].details[0], block, 'same block, same id');
      assert.equal((await s()).findings[0].partText.impact[ids[2]], undefined);
      // Into "Demonstrated impact" (formatted text): refused, the block stays.
      await open();
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=move-section-select]')", 10000));
      const rich = await b.evaluate("[...document.querySelector('[data-testid=move-section-select]').options].find((o) => o.textContent.startsWith('Impact › Demonstrated impact')).value");
      await b.evaluate(pick('[data-testid=move-section-select]', rich));
      await b.evaluate("document.querySelector('[data-testid=move-section-confirm]').click()");
      assert.ok(await b.waitFor("/Not moved: .* is formatted and this block is plain text/.test(document.body.textContent)", 10000));
      assert.equal((await s()).findings[0].details.length, 1);
    });

    await t.test('the library notice counts part text that is not kept', async () => {
      await b.evaluate(menu('save-to-library'));
      // It says first that the finding keeps its text, then names what the library copy leaves out.
      assert.ok(await b.waitFor("/This finding keeps all its text\\. The library copy will not include:/.test(document.querySelector('dialog.confirm')?.textContent || '')", 10000));
      // One line per section, its sub-sections grouped under it.
      const items = await b.evaluate("[...document.querySelectorAll('dialog.confirm [data-testid=library-unkept] li')].map((li) => li.textContent)");
      assert.ok(items.length >= 1 && items.every((x) => / sub-sections: "[^"]+"(, "[^"]+")*$| \(your own section\)$/.test(x)), JSON.stringify(items));
      assert.equal(new Set(items.map((x) => x.split(' sub-sections: ')[0])).size, items.length, 'no section listed twice');
      assert.match(await b.evaluate("document.querySelector('dialog.confirm').textContent"), /put it in Description, Additional details, Impact, Threat or Recommendations first, within that field's limit/);
      await b.evaluate("document.querySelector('dialog.confirm button.secondary').click()");
    });

    await t.test('a New blank report starts with the entry closed and no structure actions (Codex 244)', async () => {
      await b.evaluate("document.querySelector('[data-testid=new-project]').click()");
      assert.ok(await b.waitFor("!!document.querySelector('dialog [data-choice], dialog.confirm')", 10000));
      // Unsaved changes may be asked about first; then the blank/settings choice.
      for (let i = 0; i < 2 && await b.evaluate("!!document.querySelector('dialog')"); i++) {
        await b.evaluate("(document.querySelector('dialog [data-choice=blank]') || document.querySelector('dialog [data-confirm]') || document.querySelector('dialog [data-choice]')).click()");
        await new Promise((r) => setTimeout(r, 300));
      }
      assert.ok(await b.waitFor(`${snap}.findings.length === 0 && Object.keys(${snap}.project.sectionParts).length === 0`, 10000));
      await b.evaluate(nav('Sections & scoring'));
      assert.ok(await b.waitFor("!!document.querySelector('[data-testid=disclose-structure]')"));
      assert.equal(await b.evaluate("document.querySelector('[data-testid=disclose-structure]').open"), false);
    });

    assert.deepEqual(b.errors, []);
  } finally { await b.close(); }
});
