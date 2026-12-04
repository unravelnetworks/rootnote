// Findings as a spreadsheet. One row per finding, in report order, with the
// report's own wording for the rating column. Every field is quoted. A cell a spreadsheet
// would read as a formula (starting with =, +, -, @, tab or carriage return) gets a leading
// apostrophe, as the OWASP CSV injection guidance recommends, so opening the file never runs
// anything. Screenshots appear as [Screenshot id: caption]; images are not exported. Sections
// hidden in the report are left empty.
// UTF-8 with a byte-order mark and CRLF line ends, which Excel reads correctly.
import { resolveFindingPrefix, findingSectionKey } from './project.js';
import { parseRich, richToPlain } from './rich.js';
import { parseCvss, cvssLabel, cvssExportProblem, reportCvssVersion, formatFindingStatus } from '../scoring/index.js';

// Also after leading spaces or invisible characters, and full-width look-alikes, since some
// spreadsheet imports trim or fold them, including direction marks,
// soft hyphens, the minus sign and small-form look-alikes.
const FORMULA_START = /^[\s­᠎​-‏‪-‮⁠-⁤⁦-⁩﻿]*[=+\-@−﹢﹣﹦﹫＝＋－＠]|^[\t\r]/;

/** One CSV field: neutralised if it could be a formula, then quoted. */
export function csvCell(value) {
  let s = value === null || value === undefined ? '' : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** The whole file as text (with the byte-order mark), for the project `doc`. */
export function findingsCsv(doc) {
  const problem = cvssExportProblem(doc, true);
  if (problem) throw new Error(problem);
  const p = doc.project;
  const labels = p.labels;
  const label = (key) => p.sections.finding.find((s) => s.key === key)?.label ?? key;
  // A section hidden in the report stays empty here too.
  const shown = (key) => p.sections.finding.find((s) => s.key === key)?.enabled !== false;
  const cell = (key, text) => (shown(key) ? text : '');
  const prefix = resolveFindingPrefix(p);
  const images = new Map(doc.images.map((im) => [im.id, im]));
  // Rich text is written as plain text without marks; plain and code text as stored.
  const asText = (text, format) => (format === 'rich' ? richToPlain(parseRich(text)) : text);
  // v9: one column per finding custom section, in layout order, named by its title. A title that
  // repeats an earlier header (any case) gets its section id, then a number, until it is unique.
  const customs = doc.schemaVersion >= 9 ? p.sections.finding.filter((s) => s.key.startsWith('fsec-'))
    .map((s) => ({ key: s.key, id: s.key.slice(5), title: (p.findingCustomSections ?? []).find((c) => findingSectionKey(c.id) === s.key)?.title ?? s.label })) : [];
  const header = ['ID', 'Title', p.scoring.mode.startsWith('risk') ? labels.risk : labels.severity, `${cvssLabel(labels.cvss, reportCvssVersion(doc))} score`, `${cvssLabel(labels.cvss, reportCvssVersion(doc))} vector`,
    labels.status, labels.vulnerabilityType ?? 'Vulnerability type', labels.cwe ?? 'CWE', label('assets'), label('description'), label('details'),
    label('impact'), label('threat'), label('recommendation'), label('references')];
  // Compared as they appear in the file: after the formula guard and ignoring case.
  const final = (h) => (FORMULA_START.test(String(h)) ? `'${h}` : String(h)).toLowerCase();
  const used = new Set(header.map(final));
  // A name that repeats an earlier header (any case, after the formula guard) gets `tag`, then a
  // number, until it is unique.
  const unique = (title, tag) => {
    let name = title;
    for (let n = 1; used.has(final(name)); n++) name = n === 1 ? `${title} (${tag})` : `${title} (${tag}) ${n}`;
    used.add(final(name));
    return name;
  };
  // v10: one column per part, "Section: Part", right after its section's column, in layout order.
  const partsOf = (key) => (doc.schemaVersion >= 10 ? p.sectionParts?.[key] ?? [] : []);
  const partColumns = (key, sectionTitle) => partsOf(key).map((c) => ({ key, id: c.id, name: `${sectionTitle}: ${c.title}` }));
  const after = new Map(['description', 'impact', 'threat', 'recommendation'].map((k) => [k, partColumns(k, label(k))]));
  // Header positions: the fixed columns, each built-in section followed by its parts.
  const order = header.map((h, i) => ({ h, i }));
  const at = { description: 9, impact: 11, threat: 12, recommendation: 13 };
  const finalHeader = [];
  for (const { h, i } of order) {
    finalHeader.push(h);
    for (const [k, idx] of Object.entries(at)) if (idx === i) for (const c of after.get(k)) finalHeader.push(c.name = unique(c.name, `${k}/${c.id}`));
  }
  header.length = 0;
  header.push(...finalHeader);
  const customColumns = [];
  for (const c of customs) {
    header.push(unique(c.title, c.id));
    customColumns.push({ custom: c });
    for (const pc of partColumns(c.key, c.title)) { header.push(unique(pc.name, `${c.id}/${pc.id}`)); customColumns.push({ part: pc }); }
  }
  const partCell = (f, c) => { const v = f.partText?.[c.key]?.[c.id]; return cell(c.key, v ? asText(v.text, v.format) : ''); };
  const rows = doc.findings.map((f, i) => {
    // The score stays a number; the vector column next to it names its CVSS version.
    const score = f.cvss ? parseCvss(f.cvss).score.toFixed(1) : '';
    const details = !shown('details') ? '' : (f.details ?? []).map((b) => (b.type === 'text' ? asText(b.text, b.format)
      : `[Screenshot ${b.imageId}${images.get(b.imageId)?.caption ? `: ${images.get(b.imageId).caption}` : ''}]`)).join('\n\n');
    const evidence = !shown('evidence') ? [] : (f.evidence ?? []).map((id) => `[Screenshot ${id}${images.get(id)?.caption ? `: ${images.get(id).caption}` : ''}]`);
    // In CVSS-only mode the report shows no rating, so neither does this column.
    const parts = (k) => after.get(k).map((c) => partCell(f, c));
    return [`${prefix}-${i + 1}`, f.title, p.scoring.mode === 'cvss' ? '' : f.rating ?? labels.unscored, score, f.cvss ?? '',
      doc.schemaVersion >= 4 || f.status !== undefined ? formatFindingStatus(f.status ?? null, { notSet: labels.statusNotSet }) : '',
      f.vulnerabilityType ?? '', f.cwe ?? '', cell('assets', (f.affectedAssets ?? []).join('\n')), cell('description', asText(f.description ?? '', f.formats?.description)), ...parts('description'),
      [details, ...evidence].filter(Boolean).join('\n\n'), cell('impact', asText(f.impact ?? '', f.formats?.impact)), ...parts('impact'),
      cell('threat', asText(f.threat ?? '', f.formats?.threat)), ...parts('threat'),
      cell('recommendation', asText(f.recommendation ?? '', f.formats?.recommendation)), ...parts('recommendation'),
      cell('references', (f.references ?? []).map((r) => (r.url ? `${r.title} ${r.url}` : r.title)).join('\n')),
      ...customColumns.map((col) => (col.custom
        ? (() => { const v = f.sectionText?.[col.custom.id]; return cell(col.custom.key, v ? asText(v.text, v.format) : ''); })()
        : partCell(f, col.part)))];
  });
  return `\uFEFF${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
