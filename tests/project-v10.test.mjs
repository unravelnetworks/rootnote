// Schema v10 (schema/project.v10.schema.json): parts of sections (project.sectionParts, one
// layout per report), starter text (project.sectionTemplates) and each finding's part text
// (finding.partText). v9 files convert adding only the empty v10 fields; a native v10 file opens
// exactly as saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  createEmptyProject, createEmptyProjectV9, migrateV9toV10, openProjectFile, validateProjectFile, validateProjectFileV10,
  defaultFormats, findingId, findingSectionKey, limitsForVersion, projectFromSettings, newPartId, sectionUse,
  LIMITS, LIMITS_V9, LIMITS_V10, SCHEMA_VERSION, PART_SECTIONS, PART_ID, SETTINGS_KEPT, SETTINGS_DROPPED,
} from '../src/app/project.js';

const json = (d) => JSON.stringify(d);
const open = (d) => openProjectFile(json(d), Buffer.byteLength(json(d)));
const errorsOf = async (d) => (await validateProjectFile(json(d), Buffer.byteLength(json(d)))).errors ?? [];
const NOW = new Date('2026-12-04T00:00:00.000Z');
const v = (text, format = 'plain') => ({ text, format });

const finding = (n, extra = {}) => ({ id: findingId(n), title: `Finding ${n}`, rating: 'High', cvss: null, affectedAssets: [], description: 'D',
  impact: '', threat: '', recommendation: '', formats: defaultFormats(), details: [], evidence: [], references: [], status: 'open',
  cwe: '', vulnerabilityType: '', sectionText: {}, partText: {}, ...extra });

/** A v10 project: Impact in three parts, an own section "Result" with two parts, starter text,
 * part text in places, one section hidden. */
function parts() {
  const d = createEmptyProject(NOW);
  d.project.findingCustomSections = [{ id: 'Cresult01', title: 'Result' }];
  d.project.sections.finding.push({ key: findingSectionKey('Cresult01'), label: 'Result', enabled: false });
  d.project.sectionParts = {
    impact: [{ id: 'Pdemo', title: 'Demonstrated impact' }, { id: 'Ppot', title: 'Potential impact' }, { id: 'Pnot', title: 'What was not confirmed' }],
    'fsec-Cresult01': [{ id: 'Pa', title: 'Request' }, { id: 'Pb', title: 'Response' }],
    threat: [],
  };
  d.project.sectionTemplates = {
    impact: { opening: v('[[one sentence]]'), parts: { Pdemo: v('- [[what you showed]]', 'rich') } },
    'fsec-Cresult01': { parts: { Pa: v('GET /', 'code') } },
  };
  d.findings = [
    finding(1, { impact: 'Overall high.', partText: { impact: { Pdemo: v('- read invoices', 'rich'), Pnot: v('  \n', 'code') }, 'fsec-Cresult01': { Pb: v('200 OK', 'code') } }, sectionText: { Cresult01: v('Seen twice.') } }),
    finding(2),
  ];
  d.project.nextFindingNumber = 3;
  return d;
}

test('schema 10 is current; its limits add parts and starter text only', () => {
  assert.equal(SCHEMA_VERSION, 10);
  assert.equal(LIMITS, LIMITS_V10);
  assert.equal(limitsForVersion(10), LIMITS_V10);
  for (const k of Object.keys(LIMITS_V9)) assert.equal(LIMITS_V10[k], LIMITS_V9[k], k);
  assert.deepEqual([LIMITS_V10.partsPerSection, LIMITS_V10.parts, LIMITS_V10.templateValue, LIMITS_V10.templatesTotal], [8, 40, 20000, 120000]);
  assert.deepEqual(PART_SECTIONS, ['description', 'impact', 'threat', 'recommendation']);
  for (let i = 0; i < 50; i++) assert.match(newPartId(), PART_ID);
  assert.match(newPartId(), /^P[0-9a-f]{23}$/);
});

test('a new project is v10 with no parts or starter text, and opens as it is', async () => {
  const d = createEmptyProject(NOW);
  assert.equal(d.schemaVersion, 10);
  assert.deepEqual([d.project.sectionParts, d.project.sectionTemplates], [{}, {}]);
  assert.ok((await validateProjectFileV10(json(d), Buffer.byteLength(json(d)))).ok);
  const r = await open(d);
  assert.deepEqual([r.ok, r.migratedFrom], [true, null]);
  assert.deepEqual(r.project, d);
});

test('a v10 project with parts, part text and starter text opens exactly as saved', async () => {
  const d = parts();
  assert.deepEqual(await errorsOf(d), []);
  const r = await open(d);
  assert.deepEqual([r.ok, r.migratedFrom], [true, null]);
  assert.deepEqual(r.project, d, 'definitions, order, starter text, part text and hidden section kept');
});

test('v9 converts adding only the empty v10 fields; every earlier value is kept', async () => {
  const v9 = createEmptyProjectV9(NOW);
  v9.project.findingCustomSections = [{ id: 'Cx', title: 'X' }];
  v9.project.sections.finding.splice(1, 0, { key: findingSectionKey('Cx'), label: 'X', enabled: false });
  v9.project.reportFormats.scope = 'rich';
  v9.findings = [{ ...finding(1, { formats: { ...defaultFormats(), impact: 'rich' }, impact: '**x**', sectionText: { Cx: v('t', 'code') } }) }];
  delete v9.findings[0].partText;
  v9.project.nextFindingNumber = 2;
  const m = migrateV9toV10(structuredClone(v9));
  const { schemaVersion, project: { sectionParts, sectionTemplates, ...project }, findings, ...rest } = m;
  assert.equal(schemaVersion, 10);
  assert.deepEqual([sectionParts, sectionTemplates], [{}, {}]);
  assert.deepEqual(project, v9.project);
  assert.deepEqual(findings, v9.findings.map((f) => ({ ...f, partText: {} })));
  const { schemaVersion: _, project: __, findings: ___, ...rest9 } = v9;
  assert.deepEqual(rest, rest9);
  const r = await open(v9);
  assert.deepEqual([r.ok, r.migratedFrom], [true, 9]);
  assert.deepEqual(r.project, m);
  // v10 fields are refused in a v9 file.
  const early = structuredClone(v9);
  early.project.sectionParts = {};
  assert.match((await errorsOf(early)).join('\n'), /unknown field "sectionParts"/);
});

test('the validator refuses broken parts, starter text and part text, each with a named message', async () => {
  const P = (key, n) => Array.from({ length: n }, (_, i) => ({ id: `P${key.length}x${i}`, title: `Part ${i}` }));
  const cases = [
    [(d) => { d.project.sectionParts.details = []; }, /sectionParts\.details: is not a section that can have sub-sections/],
    [(d) => { d.project.sectionParts['fsec-Cnope'] = []; }, /sectionParts\.fsec-Cnope: is not a section/],
    [(d) => { d.project.sectionParts = JSON.parse('{"__proto__": []}'); }, /sectionParts\.__proto__: is not a section/],
    [(d) => { d.project.sectionParts.impact.push({ id: 'Pdemo', title: 'Again' }); }, /duplicate Pdemo/],
    [(d) => { d.project.sectionParts.impact.push({ id: 'Pnew', title: 'demonstrated IMPACT' }); }, /two sub-sections are called/],
    [(d) => { d.project.sectionParts.impact[0].id = '1bad'; }, /impact\[0\]\.id: must be a letter/],
    [(d) => { d.project.sectionParts.impact[0].id = 'constructor'; }, /constructor is a reserved name/],
    [(d) => { d.project.sectionParts.impact[0].title = ''; }, /impact\[0\]\.title/],
    [(d) => { d.project.sectionParts.impact[0].title = 'Demo	nstrated'; }, /impact\[0\]\.title: must not contain control characters/],
    [(d) => { d.project.sectionParts.impact[0].title = 'Demo\u007f'; }, /impact\[0\]\.title: must not contain control characters/],
    [(d) => { d.project.sectionParts.impact[0].extra = 1; }, /impact\[0\]: unknown field "extra"/],
    [(d) => { d.project.sectionParts.description = P('description', 9); }, /sectionParts\.description: must be a list of at most 8/],
    [(d) => {
      // Five sections of 8 parts (40), plus one part in a second own section: 41.
      for (const k of ['description', 'recommendation', 'threat', 'impact', 'fsec-Cresult01']) d.project.sectionParts[k] = P(k, 8);
      d.project.sectionTemplates = {};
      d.findings[0].partText = {};
      d.project.findingCustomSections.push({ id: 'Cmore', title: 'More' });
      d.project.sections.finding.push({ key: findingSectionKey('Cmore'), label: 'More', enabled: true });
      d.project.sectionParts['fsec-Cmore'] = [{ id: 'Plast', title: 'Last' }];
    }, /41 sub-sections; the limit is 40/],
    [(d) => { delete d.project.sectionParts; }, /sectionParts: must be an object/],
    [(d) => { d.findings[0].partText.impact.Pgone = v('x'); }, /partText\.impact\.Pgone: is not one of the section's sub-sections/],
    [(d) => { d.findings[0].partText.details = {}; }, /partText\.details: is not a section with sub-sections/],
    [(d) => { d.findings[0].partText.impact.Pdemo = { text: 'x' }; }, /Pdemo\.format: must be plain, code or rich/],
    [(d) => { d.findings[0].partText.impact.Pdemo.more = 1; }, /Pdemo: unknown field "more"/],
    [(d) => { delete d.findings[1].partText; }, /findings\[1\]\.partText: missing|partText: must be an object/],
    [(d) => { d.findings[0].impact = 'x'.repeat(15000); d.findings[0].partText.impact.Ppot = v('y'.repeat(4983)); }, /partText\.impact: this section and its sub-sections hold 20001 characters; the limit is 20000/],
    [(d) => { d.findings[0].sectionText.Cresult01 = v('x'.repeat(19000)); d.findings[0].partText['fsec-Cresult01'].Pa = v('y'.repeat(995)); }, /partText\.fsec-Cresult01: this section and its sub-sections hold 20001/],
    [(d) => { d.project.sectionTemplates.threat = { opening: v('x'), extra: 1 }; }, /sectionTemplates\.threat: unknown field "extra"/],
    [(d) => { d.project.sectionTemplates.impact.parts.Pgone = v('x'); }, /sectionTemplates\.impact\.parts\.Pgone: is not one of the section's sub-sections/],
    [(d) => { d.project.sectionTemplates.details = { opening: v('x') }; }, /sectionTemplates\.details: is not a section that can have starting text/],
    [(d) => { d.project.sectionTemplates.impact.opening = v('x'.repeat(20001)); }, /opening\.text: more than 20000/],
    [(d) => { d.project.sectionTemplates.impact.opening = v('x'.repeat(15000)); d.project.sectionTemplates.impact.parts.Ppot = v('y'.repeat(5001)); }, /starting text for this section holds 20022 characters/],
    [(d) => { delete d.project.sectionTemplates; }, /sectionTemplates: must be an object/],
  ];
  for (const [change, expect] of cases) {
    const d = parts();
    change(d);
    assert.match((await errorsOf(d)).join('\n'), expect, String(change));
  }
});

test('budgets count hidden values and own-section part text against the own-section total', async () => {
  const d = parts();
  // Result is hidden; its text and parts still count.
  assert.equal(sectionUse(d.findings[0], 'fsec-Cresult01'), 'Seen twice.'.length + '200 OK'.length);
  assert.equal(sectionUse(d.findings[0], 'impact'), 'Overall high.'.length + '- read invoices'.length + 3);
  // Seven own sections at 18,000 each (plus parts) exceed the 120,000 own-section total.
  const many = parts();
  many.project.findingCustomSections = Array.from({ length: 7 }, (_, i) => ({ id: `Cs${i}`, title: `S${i}` }));
  many.project.sections.finding = many.project.sections.finding.filter((s) => !s.key.startsWith('fsec-'));
  for (const c of many.project.findingCustomSections) many.project.sections.finding.push({ key: findingSectionKey(c.id), label: c.title, enabled: true });
  many.project.sectionParts = { 'fsec-Cs0': [{ id: 'Pq', title: 'Q' }] };
  many.project.sectionTemplates = {};
  many.findings[0].sectionText = Object.fromEntries(many.project.findingCustomSections.map((c) => [c.id, v('x'.repeat(17000))]));
  many.findings[0].partText = { 'fsec-Cs0': { Pq: v('y'.repeat(1001)) } };
  assert.match((await errorsOf(many)).join('\n'), /your own sections and their sub-sections hold 120001 characters; the limit is 120000/);
  many.findings[0].partText = { 'fsec-Cs0': { Pq: v('y'.repeat(1000)) } };
  assert.deepEqual(await errorsOf(many), []);
});

test('starter text totals at most 120,000 across sections', async () => {
  const d = parts();
  d.project.sectionTemplates = Object.fromEntries(['description', 'impact', 'threat', 'recommendation', 'fsec-Cresult01'].map((k) => [k, { opening: v('x'.repeat(20000)) }]));
  assert.deepEqual(await errorsOf(d), []);
  d.project.findingCustomSections.push({ id: 'Cmore', title: 'More' });
  d.project.sections.finding.push({ key: findingSectionKey('Cmore'), label: 'More', enabled: true });
  d.project.sectionTemplates['fsec-Cmore'] = { opening: v('x'.repeat(20000)) };
  assert.deepEqual(await errorsOf(d), [], '120,000 exactly');
  d.project.sectionTemplates.recommendation.opening = v('x'.repeat(19999));
  d.project.sectionParts.recommendation = [{ id: 'Pr', title: 'R' }];
  d.project.sectionTemplates.recommendation.parts = { Pr: v('xx') };
  assert.match((await errorsOf(d)).join('\n'), /starting text holds 120001 characters in all; the limit is 120000/);
});

test('New from settings keeps the sub-sections but not the starting text', () => {
  const next = projectFromSettings(parts(), NOW);
  assert.deepEqual(next.project.sectionParts, parts().project.sectionParts);
  assert.deepEqual(next.project.sectionTemplates, {});
  assert.deepEqual(next.findings, []);
  assert.ok(SETTINGS_KEPT.some((s) => /^sub-sections/.test(s)));
  assert.ok(SETTINGS_DROPPED.some((s) => /^starting text for new findings/.test(s)));
});

test('the v10 schema adds parts, part text and starter text; the v9 schema is unchanged', async () => {
  const raw9 = await fs.readFile(new URL('../schema/project.v9.schema.json', import.meta.url));
  const v9 = JSON.parse(raw9);
  const s = JSON.parse(await fs.readFile(new URL('../schema/project.v10.schema.json', import.meta.url), 'utf8'));
  assert.equal(v9.properties.schemaVersion.const, 9);
  assert.equal(s.properties.schemaVersion.const, 10);
  assert.ok(s.properties.project.required.includes('sectionParts') && s.properties.project.required.includes('sectionTemplates'));
  assert.ok(s.properties.findings.items.required.includes('partText'));
  assert.equal(s.properties.project.properties.sectionParts.additionalProperties.maxItems, 8);
  assert.match(s.$comment, /\(7\) schemaVersion > 10 is refused as 'newer'/);
  assert.match(s.$comment, /\(27\) Parts/);
  assert.match(s.$comment, /\(28\) finding\.partText/);
  assert.match(s.$comment, /\(29\) Starter text/);
  assert.equal(createHash('sha256').update(raw9).digest('hex').slice(0, 16), '8acf5c84c1079b3f', 'v9 schema unchanged');
});

test('part text needs a parts list for its section (Codex 237): an empty map for a section without parts is refused', async () => {
  const d = parts();
  d.findings[1].partText = { description: {} };
  assert.match((await errorsOf(d)).join('\n'), /partText\.description: is not a section with sub-sections/);
  // Starter text may still name a section that has no parts.
  const t = parts();
  t.project.sectionTemplates.description = { opening: v('x') };
  assert.deepEqual(await errorsOf(t), []);
});
