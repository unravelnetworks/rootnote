// Schema v9 (schema/project.v9.schema.json): finding custom sections (one layout per report,
// rows fsec-<id> in project.sections.finding), each finding's sectionText, report prose
// formats, and rich (formatted text) as a third format. v8 files convert adding only the
// empty v9 fields; a native v9 file opens as v10 with only the empty v10 fields added.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  createEmptyProject, createEmptyProjectV8, createEmptyProjectV9, migrateV8toV9, migrateV9toV10, openProjectFile, validateProjectFile, validateProjectFileV9,
  validateProjectFileV8, defaultFormats, findingId, findingSectionKey, limitsForVersion, projectFromSettings, textBlock,
  LIMITS, LIMITS_V8, LIMITS_V9, SCHEMA_VERSION, REPORT_FORMAT_KEYS,
} from '../src/app/project.js';

const json = (d) => JSON.stringify(d);
const open = (d) => openProjectFile(json(d), Buffer.byteLength(json(d)));
const errorsOf = async (d) => (await validateProjectFile(json(d), Buffer.byteLength(json(d)))).errors ?? [];
const NOW = new Date('2026-12-04T00:00:00.000Z');
const schemaOf = async (v) => JSON.parse(await fs.readFile(new URL(`../schema/project.v${v}.schema.json`, import.meta.url), 'utf8'));

const finding = (n, extra = {}) => ({ id: findingId(n), title: `Finding ${n}`, rating: 'High', cvss: null, affectedAssets: [], description: 'D',
  impact: '', threat: '', recommendation: '', formats: defaultFormats(), details: [], evidence: [], references: [], status: 'open',
  cwe: '', vulnerabilityType: '', ...extra });

/** A v9 project with two finding custom sections, rich text in places, and a reordered layout. */
function rich() {
  const d = createEmptyProjectV9(NOW);
  d.project.findingCustomSections = [{ id: 'Cresult01', title: 'Result' }, { id: 'Croot02', title: 'Root cause' }];
  const rows = d.project.sections.finding;
  rows.splice(2, 0, { key: findingSectionKey('Cresult01'), label: 'Result', enabled: true });
  rows.push({ key: findingSectionKey('Croot02'), label: 'Root cause', enabled: false });
  d.project.reportFormats = { executiveSummary: 'rich', scope: 'plain', ratingMethod: 'rich' };
  d.project.executiveSummary = 'Overall **high** risk.';
  d.findings = [
    finding(1, { formats: { ...defaultFormats(), impact: 'rich' }, impact: '### Demonstrated\n- read invoices', sectionText: { Cresult01: { text: '1. Log in\n2. Read', format: 'rich' }, Croot02: { text: 'Missing check', format: 'plain' } } }),
    finding(2, { details: [{ ...textBlock('`curl -i`'), format: 'rich' }], sectionText: {} }),
  ];
  d.project.nextFindingNumber = 3;
  return d;
}

test('schema 9 limits add custom sections only', () => {
  assert.equal(limitsForVersion(9), LIMITS_V9);
  assert.deepEqual([LIMITS_V9.findingSections, LIMITS_V9.sectionTextPerFinding], [12, 120000]);
  for (const k of Object.keys(LIMITS_V8)) assert.equal(LIMITS_V9[k], LIMITS_V8[k], k);
  assert.deepEqual(REPORT_FORMAT_KEYS, ['executiveSummary', 'scope', 'ratingMethod']);
});

test('a new v9 project validates as v9 and opens as v10 with nothing else changed', async () => {
  const d = createEmptyProjectV9(NOW);
  assert.equal(d.schemaVersion, 9);
  assert.deepEqual(d.project.findingCustomSections, []);
  assert.deepEqual(d.project.reportFormats, { executiveSummary: 'plain', scope: 'plain', ratingMethod: 'plain' });
  assert.ok((await validateProjectFileV9(json(d), Buffer.byteLength(json(d)))).ok);
  const r = await open(d);
  assert.deepEqual([r.ok, r.migratedFrom], [true, 9]);
  assert.deepEqual(r.project, migrateV9toV10(d));
});

test('a native v9 file with custom sections, rich text and a reordered layout opens exactly as saved', async () => {
  const d = rich();
  const r = await open(d);
  assert.equal(r.ok, true, r.errors?.join('; '));
  assert.equal(r.migratedFrom, 9);
  assert.deepEqual(r.project, migrateV9toV10(d), 'nothing reset: definitions, report formats, section text and order kept');
});

test('v8 -> v9: a reordered, hidden, relabelled layout and every format are kept; only the empty v9 fields are added', async () => {
  const v8 = createEmptyProjectV8(NOW);
  const rows = v8.project.sections.finding;
  rows.reverse();
  rows[0].enabled = false;
  rows[1].label = 'Steps to reproduce';
  v8.findings = [finding(1, { formats: { ...defaultFormats(), description: 'code' }, details: [{ ...textBlock('a\tb'), format: 'code' }] })];
  v8.project.nextFindingNumber = 2;
  assert.ok((await validateProjectFileV8(json(v8), Buffer.byteLength(json(v8)))).ok);
  const m = migrateV8toV9(structuredClone(v8));
  const { schemaVersion, project: { findingCustomSections, reportFormats, ...project }, findings, ...rest } = m;
  assert.equal(schemaVersion, 9);
  assert.deepEqual(findingCustomSections, []);
  assert.deepEqual(reportFormats, { executiveSummary: 'plain', scope: 'plain', ratingMethod: 'plain' });
  assert.deepEqual(project, v8.project);
  assert.deepEqual(findings, v8.findings.map((f) => ({ ...f, sectionText: {} })));
  const { schemaVersion: _, project: __, findings: ___, ...rest8 } = v8;
  assert.deepEqual(rest, rest8);
  const r = await open(v8);
  assert.deepEqual([r.ok, r.migratedFrom], [true, 8]);
  assert.deepEqual(r.project, migrateV9toV10(m));
});

test('the validator refuses broken finding sections, section text and formats, each with a named message', async () => {
  const cases = [
    [(d) => { d.findings[0].sectionText.Cunknown = { text: 'x', format: 'plain' }; }, /sectionText\.Cunknown: is not one of the report's finding sections/],
    [(d) => { d.findings[0].sectionText = JSON.parse('{"__proto__": {"text": "x", "format": "plain"}}'); }, /sectionText\.__proto__: is not one/],
    [(d) => { d.findings[0].sectionText.Cresult01 = { text: 'x' }; }, /Cresult01\.format: must be plain, code or rich/],
    [(d) => { d.findings[0].sectionText.Cresult01.extra = 1; }, /Cresult01: unknown field "extra"/],
    [(d) => { d.findings[0].sectionText.Cresult01.text = 'x'.repeat(LIMITS.text + 1); }, /Cresult01\.text: more than 20000/],
    [(d) => { delete d.findings[1].sectionText; }, /findings\[1\]\.sectionText: missing|sectionText: must be an object/],
    [(d) => { d.findings[1].sectionText = []; }, /sectionText: must be an object/],
    [(d) => { d.project.findingCustomSections.push({ id: 'Cresult01', title: 'Again' }); d.project.sections.finding.push({ key: 'fsec-Cresult01', label: 'Again', enabled: true }); }, /duplicate Cresult01/],
    [(d) => { d.project.customSections.push({ id: 'Croot02', title: 'Report one', text: '', format: 'plain' }); d.project.sections.report.push({ key: 'custom-Croot02', label: 'Report one', enabled: true }); }, /duplicate Croot02/],
    [(d) => { for (let i = 0; i < 11; i++) { d.project.findingCustomSections.push({ id: `Cx${i}`, title: `S${i}` }); d.project.sections.finding.push({ key: `fsec-Cx${i}`, label: `S${i}`, enabled: true }); } }, /findingCustomSections: must be a list of at most 12/],
    [(d) => { d.project.sections.finding = d.project.sections.finding.filter((s) => s.key !== 'fsec-Croot02'); }, /must list each of/],
    [(d) => { d.project.sections.finding.find((s) => s.key === 'fsec-Cresult01').label = 'Outcome'; }, /row for finding section Cresult01 must be labelled with its title/],
    [(d) => { d.project.findingCustomSections[0].extra = 1; }, /findingCustomSections\[0\]: unknown field "extra"/],
    [(d) => { d.project.reportFormats.scope = 'code'; }, /reportFormats\.scope: must be plain or rich/],
    [(d) => { delete d.project.reportFormats.ratingMethod; }, /reportFormats\.ratingMethod: must be plain or rich/],
    [(d) => { d.project.reportFormats.title = 'rich'; }, /reportFormats: unknown field "title"/],
    [(d) => { d.findings[0].formats.description = 'html'; }, /formats\.description: must be plain, code or rich/],
  ];
  for (const [mutate, re] of cases) {
    const d = rich();
    mutate(d);
    assert.match((await errorsOf(d)).join('\n'), re, re.source);
  }
  // The total per finding counts hidden sections too.
  const big = rich();
  for (let i = 0; i < 6; i++) { const id = `Cbig${i}`; big.project.findingCustomSections.push({ id, title: `B${i}` }); big.project.sections.finding.push({ key: `fsec-${id}`, label: `B${i}`, enabled: false }); big.findings[0].sectionText[id] = { text: 'x'.repeat(20000), format: 'plain' }; }
  assert.match((await errorsOf(big)).join('\n'), /custom sections total 120030 characters; the limit is 120000/);
});

test('older files cannot carry v9 fields or rich text', async () => {
  const v8 = createEmptyProjectV8(NOW);
  v8.findings = [finding(1, { formats: { ...defaultFormats(), impact: 'rich' } })];
  v8.project.nextFindingNumber = 2;
  assert.match((await errorsOf(v8)).join('\n'), /formats\.impact: must be plain or code/);
  const withField = createEmptyProjectV8(NOW);
  withField.project.reportFormats = { executiveSummary: 'plain', scope: 'plain', ratingMethod: 'plain' };
  assert.match((await errorsOf(withField)).join('\n'), /unknown field "reportFormats"/);
  assert.equal((await openProjectFile(json({ ...createEmptyProject(NOW), schemaVersion: 11 }), 11)).newer, true);
});

test('New from settings keeps finding sections and report formats, but no finding or its text', () => {
  const next = projectFromSettings(rich(), NOW);
  assert.deepEqual(next.project.findingCustomSections, [{ id: 'Cresult01', title: 'Result' }, { id: 'Croot02', title: 'Root cause' }]);
  assert.deepEqual(next.project.sections.finding.map((s) => s.key), rich().project.sections.finding.map((s) => s.key));
  assert.deepEqual(next.project.reportFormats, { executiveSummary: 'rich', scope: 'plain', ratingMethod: 'rich' });
  assert.deepEqual(next.findings, []);
  assert.equal(next.project.executiveSummary, '');
});

test('the frozen v9 schema adds the finding sections, section text, report formats and rich; v8 stays byte-identical', async () => {
  const raw8 = await fs.readFile(new URL('../schema/project.v8.schema.json', import.meta.url));
  assert.equal(createHash('sha256').update(raw8).digest('hex').slice(0, 16), '276c832a06a222bd', 'v8 schema unchanged');
  const v8 = await schemaOf(8), v9 = await schemaOf(9);
  assert.equal(v9.properties.schemaVersion.const, 9);
  assert.deepEqual(v9.$defs.textFormat.enum, ['plain', 'code', 'rich']);
  assert.equal(v9.properties.project.properties.findingCustomSections.maxItems, 12);
  assert.deepEqual(v9.properties.project.properties.reportFormats.required, ['executiveSummary', 'scope', 'ratingMethod']);
  assert.ok(v9.properties.findings.items.required.includes('sectionText'));
  assert.match(v9.$comment, /v8 to v9: project\.findingCustomSections \[\]/);
  assert.match(v9.$comment, /\(7\) schemaVersion > 9 is refused as 'newer'/);
  const strip = (s) => { const c = structuredClone(s); delete c.$id; delete c.title; delete c.$comment; c.properties.schemaVersion = null; c.$defs.textFormat = null;
    c.properties.project.properties.sections.properties.finding = null;
    delete c.properties.project.properties.findingCustomSections; delete c.properties.project.properties.reportFormats; delete c.properties.findings.items.properties.sectionText;
    c.properties.project.required = c.properties.project.required.filter((k) => k !== 'findingCustomSections' && k !== 'reportFormats');
    c.properties.findings.items.required = c.properties.findings.items.required.filter((k) => k !== 'sectionText'); return c; };
  assert.deepEqual(strip(v9), strip(v8), 'everything else is the v8 schema');
  // Parity with the validator: a populated custom layout fits the schema's layout bounds and keys.
  const fin = v9.properties.project.properties.sections.properties.finding;
  const d = rich();
  assert.equal(fin.maxItems, 20);
  assert.ok(d.project.sections.finding.length > 8 && d.project.sections.finding.length <= fin.maxItems);
  const builtins = fin.items.properties.key.anyOf[0].enum, keyPattern = new RegExp(fin.items.properties.key.anyOf[1].pattern);
  for (const row of d.project.sections.finding) assert.ok(builtins.includes(row.key) || keyPattern.test(row.key), row.key);
  const idPattern = new RegExp(v9.properties.project.properties.findingCustomSections.items.properties.id.pattern);
  for (const c of d.project.findingCustomSections) assert.match(c.id, idPattern);
  for (const id of ['constructor', 'prototype', '__proto__']) { assert.doesNotMatch(id, idPattern); assert.doesNotMatch(`fsec-${id}`, keyPattern); }
});

test('reserved names cannot be finding section ids, so every accepted section can hold text', async () => {
  for (const id of ['constructor', 'prototype']) {
    const d = rich();
    d.project.findingCustomSections.push({ id, title: 'Reserved' });
    d.project.sections.finding.push({ key: findingSectionKey(id), label: 'Reserved', enabled: true });
    assert.ok((await errorsOf(d)).includes(`project.findingCustomSections[2].id: ${id} is a reserved name`), id);
  }
  // An ordinary accepted id holds text, empty or not.
  const ok = rich();
  ok.project.findingCustomSections.push({ id: 'Cthird03', title: 'Third' });
  ok.project.sections.finding.push({ key: findingSectionKey('Cthird03'), label: 'Third', enabled: true });
  assert.deepEqual(await errorsOf(ok), []);
  ok.findings[1].sectionText.Cthird03 = { text: 'Kept', format: 'plain' };
  assert.deepEqual(await errorsOf(ok), []);
});
