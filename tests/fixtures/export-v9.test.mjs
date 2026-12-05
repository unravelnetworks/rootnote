// Word export of schema 9: finding custom sections are H2 like built-in finding sections, in
// layout order; rich text renders bold, italic, inline code (CodeChar character style), bullets,
// numbered lists that each restart at 1, and sub-headings one level below their section.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { exportDocx } from '../../src/export-docx/index.js';
import { createReportPlan } from '../../src/export-docx/plan.js';
import { createEmptyProject, defaultFormats, findingId, findingSectionKey } from '../../src/app/project.js';

const finding = (n, extra = {}) => ({ id: findingId(n), title: `Finding ${n}`, rating: 'High', cvss: null, affectedAssets: [], description: 'D',
  impact: '', threat: '', recommendation: '', formats: defaultFormats(), details: [], evidence: [], references: [], status: 'open',
  cwe: '', vulnerabilityType: '', sectionText: {}, partText: {}, ...extra });

function project() {
  const d = createEmptyProject(new Date('2026-12-04T00:00:00.000Z'));
  d.project.title = 'Rich report';
  d.project.findingCustomSections = [{ id: 'Cresult01', title: 'Result' }, { id: 'Chidden02', title: 'Hidden one' }, { id: 'Cempty03', title: 'Empty one' }];
  const rows = d.project.sections.finding;
  rows.splice(1, 0, { key: findingSectionKey('Cresult01'), label: 'Result', enabled: true });
  rows.push({ key: findingSectionKey('Chidden02'), label: 'Hidden one', enabled: false }, { key: findingSectionKey('Cempty03'), label: 'Empty one', enabled: true });
  d.project.reportFormats = { executiveSummary: 'rich', scope: 'plain', ratingMethod: 'plain' };
  d.project.executiveSummary = '### Outcome\nOverall **high** risk with `admin` access.';
  d.project.scope = '**not bold** in plain';
  d.findings = [
    finding(1, { formats: { ...defaultFormats(), impact: 'rich' }, impact: '1. First\n2. Second', sectionText: {
      Cresult01: { text: '### Steps\n1. Log in\n2. Read *all* invoices', format: 'rich' }, Chidden02: { text: 'secret', format: 'plain' }, Cempty03: { text: '### \n- ', format: 'rich' } } }),
    finding(2, { formats: { ...defaultFormats(), impact: 'rich' }, impact: '1. Again one' }),
  ];
  d.project.nextFindingNumber = 3;
  return d;
}

const paras = (xml) => xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) ?? [];
const textOf = (p) => (p.match(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, '')).join('');
const styleOf = (p) => p.match(/<w:pStyle w:val="([^"]+)"/)?.[1];

test('the plan lists custom sections in layout order; hidden and empty ones print nothing', () => {
  const plan = createReportPlan(project());
  const keys = plan.findings[0].sections.map((s) => s.key);
  assert.ok(keys.includes('fsec-Cresult01'));
  assert.ok(!keys.includes('fsec-Chidden02'), 'hidden');
  assert.ok(!keys.includes('fsec-Cempty03'), 'renders nothing');
  assert.ok(keys.indexOf('fsec-Cresult01') < keys.indexOf('description'), 'layout order');
  const result = plan.findings[0].sections.find((s) => s.key === 'fsec-Cresult01');
  assert.equal(result.label, 'Result');
  assert.equal(result.rich.blocks[0].type, 'heading');
});

test('Word: custom section H2, rich sub-headings one level down, bold, italic, CodeChar, restarting numbered lists', async () => {
  for (const paperSize of ['A4', 'Letter']) {
    const z = await JSZip.loadAsync(await exportDocx(project(), { paperSize }));
    const xml = await z.file('word/document.xml').async('string');
    const styles = await z.file('word/styles.xml').async('string');
    const numbering = await z.file('word/numbering.xml').async('string');
    const ps = paras(xml);
    const find = (t) => ps.find((p) => textOf(p) === t);
    assert.equal(styleOf(find('Result')), 'Heading2');
    assert.equal(styleOf(find('Steps')), 'Heading3', 'sub-heading inside a finding section');
    assert.equal(styleOf(find('Outcome')), 'Heading2', 'sub-heading inside a report section');
    assert.ok(!ps.some((p) => textOf(p) === 'Hidden one' || textOf(p) === 'secret' || textOf(p) === 'Empty one'));
    const risk = ps.find((p) => textOf(p).startsWith('Overall'));
    assert.match(risk, /<w:b\/>[\s\S]*?<w:t[^>]*>high<\/w:t>/);
    assert.match(risk, /<w:rStyle w:val="CodeChar"\/>[\s\S]*?<w:t[^>]*>admin<\/w:t>/);
    assert.match(find('Read all invoices') ?? ps.find((p) => textOf(p) === 'Read all invoices'), /<w:i\/>/);
    assert.equal(textOf(ps.find((p) => textOf(p).includes('not bold'))), '**not bold** in plain', 'plain text stays literal');
    assert.match(styles, /w:type="character" w:styleId="CodeChar"/);
    // Each numbered list is its own numbering instance, restarting at 1.
    const numIds = ['Log in', 'First', 'Again one'].map((t) => find(t)?.match(/<w:numId w:val="(\d+)"/)?.[1]);
    assert.ok(numIds.every(Boolean), String(numIds));
    assert.equal(new Set(numIds).size, 3, 'no numbering shared across lists or findings');
    for (const id of numIds) {
      const at = numbering.indexOf(`<w:num w:numId="${id}">`);
      assert.ok(at >= 0, `num ${id}`);
      assert.ok(numbering.slice(at, numbering.indexOf('</w:num>', at)).includes('<w:startOverride w:val="1"/>'), `num ${id} restarts at 1`);
    }
    for (const p of ps) assert.ok((p.match(/<w:pStyle\b/g) ?? []).length <= 1);
  }
});

test('Word: inline code keeps surrounding bold and italic, and its tabs are Word tabs (Codex 221)', async () => {
  const d = project();
  d.project.executiveSummary = '**bold `a\tb` end** and *it `c`*';
  const xml = await (await JSZip.loadAsync(await exportDocx(d))).file('word/document.xml').async('string');
  const p = paras(xml).find((x) => textOf(x).startsWith('bold'));
  const runsOf = (s) => s.match(/<w:r>[\s\S]*?<\/w:r>/g) ?? [];
  const codeRuns = runsOf(p).filter((r) => r.includes('w:val="CodeChar"'));
  assert.equal(codeRuns.length, 4, 'a, tab, b, c');
  for (const r of codeRuns.slice(0, 3)) assert.match(r, /<w:b\/>/);
  assert.match(codeRuns[3], /<w:i\/>/);
  assert.ok(codeRuns.some((r) => r.includes('<w:tab/>')));
  assert.ok(!p.includes('\t'), 'no literal tab character');
});
