// Schema 9 in the text outputs: CSV gets one column per finding custom section (layout order,
// collision-proof headers, hidden sections empty) and rich text as plain text, neutralised only
// in the final cell; Markdown and copied findings render rich text from its tree, with
// sub-headings one level below the section they are in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyProject, defaultFormats, findingId, findingSectionKey } from '../src/app/project.js';
import { findingsCsv } from '../src/app/csv.js';
import { reportMarkdown } from '../src/app/report-markdown.js';
import { findingText } from '../src/app/finding-text.js';

const finding = (n, extra = {}) => ({ id: findingId(n), title: `Finding ${n}`, rating: 'High', cvss: null, affectedAssets: [], description: 'D',
  impact: '', threat: '', recommendation: '', formats: defaultFormats(), details: [], evidence: [], references: [], status: 'open',
  cwe: '', vulnerabilityType: '', sectionText: {}, partText: {}, ...extra });

function project() {
  const d = createEmptyProject(new Date('2026-12-04T00:00:00.000Z'));
  d.project.findingCustomSections = [
    { id: 'Cres01', title: 'Result' }, { id: 'Cres02', title: 'result' }, { id: 'Cimp03', title: 'Impact' }, { id: 'Chid04', title: 'Hidden' },
  ];
  const rows = d.project.sections.finding;
  rows.push(...d.project.findingCustomSections.map((c) => ({ key: findingSectionKey(c.id), label: c.title, enabled: c.id !== 'Chid04' })));
  d.project.reportFormats = { executiveSummary: 'rich', scope: 'plain', ratingMethod: 'plain' };
  d.project.executiveSummary = '### Outcome\nOverall **high** risk.';
  d.findings = [finding(1, {
    formats: { ...defaultFormats(), impact: 'rich' }, impact: '=SUM(A1) and **bold**',
    sectionText: { Cres01: { text: '1. Log in\n2. Read *all*', format: 'rich' }, Cres02: { text: '-dash first', format: 'plain' }, Chid04: { text: 'secret', format: 'plain' } },
  })];
  d.project.nextFindingNumber = 2;
  return d;
}
const parseCsv = (text) => {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 1; i < text.length; i++) { // skip the BOM
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\r') {} else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  return rows;
};

test('CSV: one column per custom section in layout order, headers unique against each other and the built-ins', () => {
  const [header, row] = parseCsv(findingsCsv(project()));
  const custom = header.slice(-4);
  assert.deepEqual(custom, ['Result', 'result (Cres02)', 'Impact (Cimp03)', 'Hidden']);
  assert.equal(new Set(header.map((h) => h.toLowerCase())).size, header.length);
  const at = (h) => row[header.indexOf(h)];
  assert.equal(at('Result'), '1. Log in\n2. Read all', 'rich as plain text');
  assert.equal(at('result (Cres02)'), "'-dash first", 'neutralised in the final cell');
  assert.equal(at('Hidden'), '', 'hidden section stays empty');
  assert.equal(at('Impact'), "'=SUM(A1) and bold", 'built-in rich field as plain text, then neutralised');
});

test('CSV: a title repeating a generated header still gets a unique one', () => {
  const d = project();
  d.project.findingCustomSections.push({ id: 'Cx05', title: 'result (Cres02)' });
  d.project.sections.finding.push({ key: findingSectionKey('Cx05'), label: 'result (Cres02)', enabled: true });
  const [header] = parseCsv(findingsCsv(d));
  assert.equal(new Set(header.map((h) => h.toLowerCase())).size, header.length);
  assert.equal(header.at(-1), 'result (Cres02) (Cx05)');
});

test('Markdown: rich report prose and custom sections render from the tree; plain text stays escaped', () => {
  const md = reportMarkdown(project());
  assert.match(md, /## Executive summary\n\n### Outcome\n\nOverall \*\*high\*\* risk\./);
  assert.ok(md.includes('#### Result\n\n1. Log in\n2. Read *all*'), md);
  assert.ok(md.includes('#### result\n\n\\-dash first'), 'plain text keeps its escaping');
  assert.doesNotMatch(md, /secret/);
  assert.doesNotMatch(md, /'=SUM/, 'no CSV apostrophe outside the CSV');
});

test('copied finding: Markdown and plain text, sub-headings below the section', () => {
  const d = project();
  d.findings[0].sectionText.Cres01.text = '### Steps\n- one';
  const md = findingText(d, 0);
  assert.match(md, /### Result\n\n#### Steps\n\n- one/);
  const plain = findingText(d, 0, { markdown: false });
  assert.match(plain, /Result\n------\n\nSteps\n\n- one/);
  assert.match(plain, /=SUM\(A1\) and bold/);
});

test('Check & export scans own sections (hidden too) and formatted text as it renders; a prompt counts once', async () => {
  const { checklist } = await import('../src/editor/checklist.js');
  const d = project();
  d.project.client = 'Fictional client';
  d.findings[0].sectionText.Chid04 = { text: '[[supply observed evidence]] {client}', format: 'rich' };
  d.findings[0].sectionText.Cres01 = { text: 'TO**DO** later and [[one]]', format: 'rich' };
  const w = checklist(d).filter((x) => x.go === 'F-001').map((x) => x.text);
  assert.ok(w.some((t) => /Unfilled \{client\} in Hidden/.test(t)), w.join('\n'));
  assert.ok(w.some((t) => /placeholder text/.test(t)), 'TO**DO** renders TODO');
  assert.ok(w.some((t) => /^2 unfilled \[\[…\]\] prompts/.test(t)), w.join('\n'));
});

test('CSV headers stay unique after formula neutralisation', () => {
  const d = project();
  d.project.findingCustomSections.push({ id: 'Cf1', title: '=X' }, { id: 'Cf2', title: "'=X" });
  d.project.sections.finding.push({ key: findingSectionKey('Cf1'), label: '=X', enabled: true }, { key: findingSectionKey('Cf2'), label: "'=X", enabled: true });
  const [header] = parseCsv(findingsCsv(d));
  assert.equal(new Set(header).size, header.length, header.join(' | '));
});

test('token warnings follow formatted text: split tokens that print are found; inline code is not (Codex 224)', async () => {
  const { checklist } = await import('../src/editor/checklist.js');
  const d = project();
  d.project.client = 'Fictional client';
  d.findings[0].description = 'Owned by {cl**ient**}';
  d.findings[0].formats = { ...d.findings[0].formats, description: 'rich' };
  d.findings[0].recommendation = 'Run `curl {client}` as shown';
  d.findings[0].formats.recommendation = 'rich';
  d.findings[0].threat = '{client} plain';
  const w = checklist(d).filter((x) => x.go === 'F-001' && x.kind === 'token').map((x) => x.text).join('\n');
  assert.match(w, /\{client\} in Description and Threat/);
  assert.doesNotMatch(w, /Recommendations/);
});

test('payload lists in double brackets are not prompts; real prompts still are (0.6.1 tester report)', async () => {
  const { countPrompts } = await import('../src/app/starter-library.js');
  for (const s of ["[['cat', 'flag.txt']]", '[[1, 2], [3, 4]]', '[["a", "b"]]', '[[ {"k": 1} ]]', "args: [['-c', 'id']]"]) assert.equal(countPrompts(s), 0, s);
  assert.equal(countPrompts('[[affected endpoint]] and [[time, environment or access limits; "None" if none]]'), 2);
  assert.equal(countPrompts('[[Überprüfung]]'), 1, 'any letter');
});

test('every prompt shipped in the starter library and starter projects is still recognised', async () => {
  const { readFileSync } = await import('node:fs');
  const { countPrompts } = await import('../src/app/starter-library.js');
  const OLD = /\[\[[^\[\]\n]{1,300}\]\]/g; // the rule before 0.6.1
  const strings = [];
  const walk = (v) => { if (typeof v === 'string') strings.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  for (const p of ['../src/app/starter-library.json', '../release-template/starters/web-application-test.rootnote.json', '../release-template/starters/api-test.rootnote.json']) walk(JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8')));
  const old = strings.reduce((n, s) => n + (s.match(OLD) || []).length, 0);
  assert.ok(old > 100, `${old} shipped prompts`);
  assert.equal(strings.reduce((n, s) => n + countPrompts(s), 0), old);
  assert.equal(countPrompts('[[ affected endpoint ]]'), 1, 'spaces before the letter');
  assert.equal(countPrompts('[[foo, bar]]'), 1, 'a list of bare words still looks like a prompt');
});
