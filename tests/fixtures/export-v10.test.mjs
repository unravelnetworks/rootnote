// Outputs of schema 10: parts of sections. In Word a part is a Heading 3 under its section and a
// formatted sub-heading inside a part is a Heading 4; the preview plan, Markdown, copied findings,
// CSV and Check & export follow the same layout. Empty parts print nothing; a section whose own
// text and parts are all empty is left out; hidden sections stay hidden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { exportDocx } from '../../src/export-docx/index.js';
import { createReportPlan } from '../../src/export-docx/plan.js';
import { createEmptyProject, defaultFormats, findingId, findingSectionKey } from '../../src/app/project.js';
import { findingsCsv } from '../../src/app/csv.js';
import { findingText } from '../../src/app/finding-text.js';
import { reportMarkdown } from '../../src/app/report-markdown.js';

const v = (text, format = 'plain') => ({ text, format });
const finding = (n, extra = {}) => ({ id: findingId(n), title: `Finding ${n}`, rating: 'High', cvss: null, affectedAssets: [], description: 'D',
  impact: '', threat: '', recommendation: '', formats: defaultFormats(), details: [], evidence: [], references: [], status: 'open',
  cwe: '', vulnerabilityType: '', sectionText: {}, partText: {}, ...extra });

function project() {
  const d = createEmptyProject(new Date('2026-12-04T00:00:00.000Z'));
  d.project.title = 'Parts report';
  d.project.findingCustomSections = [{ id: 'Cres', title: 'Result' }, { id: 'Chid', title: 'Hidden one' }];
  d.project.sections.finding.push({ key: findingSectionKey('Cres'), label: 'Result', enabled: true }, { key: findingSectionKey('Chid'), label: 'Hidden one', enabled: false });
  d.project.sectionParts = {
    impact: [{ id: 'Pdemo', title: 'Demonstrated impact' }, { id: 'Ppot', title: 'Potential impact' }, { id: 'Pnot', title: 'What was not confirmed' }],
    threat: [{ id: 'Pt', title: 'Attacker' }],
    'fsec-Cres': [{ id: 'Preq', title: 'Request' }, { id: 'Presp', title: '=Response' }],
    'fsec-Chid': [{ id: 'Px', title: 'Secret part' }],
  };
  d.findings = [
    // Impact: opening text and two parts (the third empty); Result: no own text, parts only.
    finding(1, {
      impact: 'Overall high.',
      partText: {
        impact: { Pdemo: v('### Proof\n- read **all** invoices\n1. one\n2. two', 'rich'), Pnot: v('   ') , Ppot: v('Could change payouts.') },
        'fsec-Cres': { Preq: v('GET /invoices/1043', 'code'), Presp: v('200 OK') },
        'fsec-Chid': { Px: v('hidden text') },
      },
    }),
    // Threat has only an empty part and no text: the section is left out.
    finding(2, { partText: { threat: { Pt: v('', 'rich') }, impact: { Pdemo: v('1. again', 'rich') } } }),
  ];
  d.project.nextFindingNumber = 3;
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
const paras = (xml) => xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) ?? [];
const textOf = (p) => (p.match(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, '')).join('');
const styleOf = (p) => p.match(/<w:pStyle w:val="([^"]+)"/)?.[1];

test('the plan: parts in layout order, empty parts left out, parts-only sections kept, empty and hidden sections left out', () => {
  const plan = createReportPlan(project());
  const [f1, f2] = plan.findings;
  const impact = f1.sections.find((s) => s.key === 'impact');
  assert.equal(impact.hasText, true);
  assert.deepEqual(impact.parts.map((p) => [p.partId, p.title]), [['Pdemo', 'Demonstrated impact'], ['Ppot', 'Potential impact']]);
  assert.equal(impact.keepTogether, false);
  const result = f1.sections.find((s) => s.key === 'fsec-Cres');
  assert.equal(result.hasText, false);
  assert.deepEqual(result.parts.map((p) => p.partId), ['Preq', 'Presp']);
  assert.ok(!f1.sections.some((s) => s.key === 'fsec-Chid'), 'hidden section and its parts stay hidden');
  assert.ok(!f2.sections.some((s) => s.key === 'threat'), 'section with only empty parts is left out');
  assert.deepEqual(f2.sections.find((s) => s.key === 'impact').parts.map((p) => p.partId), ['Pdemo']);
});

test('Word: section H2, opening text, part titles H3, formatted sub-headings inside parts H4; lists restart', async () => {
  for (const paperSize of ['A4', 'Letter']) {
    const z = await JSZip.loadAsync(await exportDocx(project(), { paperSize }));
    const xml = await z.file('word/document.xml').async('string');
    const styles = await z.file('word/styles.xml').async('string');
    const ps = paras(xml);
    const at = (t) => ps.findIndex((p) => textOf(p) === t);
    const find = (t) => ps[at(t)];
    assert.equal(styleOf(find('Impact')), 'Heading2');
    assert.equal(styleOf(find('Demonstrated impact')), 'Heading3');
    assert.equal(styleOf(find('Proof')), 'Heading4', 'sub-heading inside a part');
    assert.equal(styleOf(find('Potential impact')), 'Heading3');
    assert.ok(at('Impact') < at('Overall high.') && at('Overall high.') < at('Demonstrated impact') && at('Demonstrated impact') < at('Proof')
      && at('Proof') < at('Potential impact') && at('Potential impact') < at('Could change payouts.'), 'order: section, opening, parts');
    assert.equal(at('What was not confirmed'), -1, 'empty part not printed');
    assert.equal(styleOf(find('Result')), 'Heading2');
    assert.equal(styleOf(find('Request')), 'Heading3');
    assert.equal(styleOf(find('GET /invoices/1043')), 'Code');
    assert.equal(styleOf(find('=Response')), 'Heading3', 'a part title is literal text');
    for (const t of ['Hidden one', 'Secret part', 'hidden text', 'Attacker']) assert.equal(at(t), -1, t);
    assert.match(find('read all invoices'), /<w:b\/>/);
    assert.match(styles, /w:styleId="Heading4"/);
    const ids = ['one', 'again'].map((t) => find(t)?.match(/<w:numId w:val="(\d+)"/)?.[1]);
    assert.ok(ids.every(Boolean) && ids[0] !== ids[1], String(ids));
  }
});

test('Markdown and copied findings: parts one heading level below the section, their sub-headings one more', () => {
  const md = findingText(project(), 0);
  assert.match(md, /\n### Impact\n\nOverall high\.\n\n#### Demonstrated impact\n\n##### Proof\n/);
  assert.match(md, /\n#### Potential impact\n\nCould change payouts\./);
  assert.match(md, /\n### Result\n\n#### Request\n\n```\nGET \/invoices\/1043\n```/);
  assert.doesNotMatch(md, /What was not confirmed|Secret part|hidden text/);
  const plain = findingText(project(), 0, { markdown: false });
  assert.match(plain, /Demonstrated impact\n\nProof/);
  const report = reportMarkdown(project());
  assert.match(report, /Demonstrated impact/);
});

test('CSV: one column per part after its section, "Section: Part", hidden parts empty, headers neutralised', () => {
  const rows = parseCsv(findingsCsv(project()));
  const header = rows[0];
  const i = header.indexOf('Impact');
  assert.deepEqual(header.slice(i, i + 4), ['Impact', 'Impact: Demonstrated impact', 'Impact: Potential impact', 'Impact: What was not confirmed']);
  const t = header.indexOf('Threat');
  assert.equal(header[t + 1], 'Threat: Attacker');
  const r = header.indexOf('Result');
  assert.deepEqual(header.slice(r, r + 3), ['Result', 'Result: Request', 'Result: =Response']);
  assert.ok(header.includes('Hidden one: Secret part'));
  assert.equal(rows[1][header.indexOf('Hidden one: Secret part')], '', 'hidden section stays empty');
  assert.equal(rows[1][header.indexOf('Result: =Response')], '200 OK');
});

test('Check & export scans part text, hidden too, labelled Section › Part', async () => {
  const { checklist } = await import('../../src/editor/checklist.js');
  const d = project();
  d.project.client = 'Fictional client';
  d.findings[0].partText['fsec-Chid'].Px = v('{client} and [[evidence]]');
  const w = checklist(d).filter((x) => x.go === 'F-001').map((x) => x.text);
  assert.ok(w.some((t) => /Unfilled \{client\} in Hidden one › Secret part/.test(t)), w.join('\n'));
  assert.ok(w.some((t) => /unfilled \[\[…\]\] prompt/.test(t)), w.join('\n'));
});

test('Check & export checks part titles where they print (Codex 237)', async () => {
  const { checklist } = await import('../../src/editor/checklist.js');
  const d = project();
  d.project.sectionParts.impact[1].title = 'Impact for [[client name]]';
  const w = checklist(d).filter((x) => x.go === 'F-001').map((x) => x.text);
  assert.ok(w.some((t) => /unfilled \[\[…\]\] prompt/.test(t)), w.join('\n'));
  // Finding 2 has no text in that part, so its title does not print there.
  const w2 = checklist(d).filter((x) => x.go === 'F-002').map((x) => x.text);
  assert.ok(!w2.some((t) => /unfilled \[\[…\]\] prompt/.test(t)), w2.join('\n'));
});
