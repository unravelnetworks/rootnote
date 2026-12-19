// Pre-export warnings. They certify nothing. Most never stop an export; those that do say which
// in `stops` ('word', 'pdf', 'markdown', 'csv'): a missing screenshot stops Word, PDF and
// Markdown; a CVSS score in another version than the report's stops every output that carries
// CVSS (all four when the report shows CVSS, only the CSV when it does not). `choice` marks a
// deliberate setting (a hidden section), shown quietly and not counted. `go` names the view that
// fixes each one: 'details', 'layout' or a finding id.
import { resolveFindingPrefix, screenshotRefs } from '../app/project.js';
import { countPrompts } from '../app/starter-library.js';
import { tokensIn, richTokensIn } from '../app/name-tokens.js';
import { parseRich, richToPlain } from '../app/rich.js';
import { cvssVersion, reportCvssVersion, staleCvssLabel } from '../scoring/index.js';

const PLACEHOLDER = /\b(TODO|TBD|FIXME|lorem ipsum|XXX)\b|\[(insert|placeholder)[^\]]*\]/i;

/** Unfilled {client} / {application}: one warning per area, naming the fields. `fields` is a
 * list of [field name, text]. Hidden sections count too: they can be shown later. */
function tokenWarning(warnings, where, go, fields) {
  const at = { client: [], application: [] };
  for (const [name, text, format] of fields) {
    const n = format === 'rich' ? richTokensIn(text) : tokensIn(text);
    for (const t of ['client', 'application']) if (n[t] && !at[t].includes(name)) at[t].push(name);
  }
  const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);
  const parts = ['client', 'application'].filter((t) => at[t].length).map((t) => `{${t}} in ${and(at[t])}`);
  if (parts.length) warnings.push({ where, go, kind: 'token', text: `Unfilled ${parts.join('; ')}. Replace ${parts.length > 1 || at.client.length + at.application.length > 1 ? 'each' : 'it'} with the right name, or delete it.` });
}

export function checklist(doc) {
  const warnings = [];
  const p = doc.project;
  const enabled = (group, key) => p.sections[group].find((s) => s.key === key).enabled;
  const mode = p.scoring.mode;
  if (!p.title.trim()) warnings.push({ where: 'Details & cover', go: 'details', text: 'Report title is empty.' });
  if (!(p.client || '').trim()) warnings.push({ where: 'Details & cover', go: 'details', text: 'Client is empty.' });
  if (enabled('report', 'executiveSummary') && !(p.executiveSummary || '').trim()) warnings.push({ where: 'Details & cover', go: 'details', text: 'Executive summary is empty.' });
  if (enabled('report', 'scope') && !(p.scope || '').trim()) warnings.push({ where: 'Details & cover', go: 'details', text: 'Scope is empty.' });
  if (!doc.findings.length) warnings.push({ where: 'Findings', text: 'The report has no findings.' });
  const hidden = [...p.sections.report, ...p.sections.finding].filter((s) => !s.enabled).map((s) => s.label);
  // A deliberate setting, not a problem: shown quietly as a choice, never counted (255 item 5).
  if (hidden.length) warnings.push({ where: 'Sections & scoring', go: 'layout', choice: true, text: `${hidden.join(', ')} ${hidden.length > 1 ? 'are' : 'is'} hidden in the report. ${hidden.length > 1 ? 'Their' : 'Its'} content stays saved.` });

  const images = new Map(doc.images.map((im) => [im.id, im]));
  // Each value is text or [text, format]. Formatted (rich) text is checked as typed and as it
  // renders (TO**DO** prints TODO); a prompt found both ways counts once.
  const rendered = (text, format) => (format === 'rich' ? richToPlain(parseRich(text || '')) : '');
  const scan = (where, go, values) => {
    const items = values.map((v) => (Array.isArray(v) ? v : [v, 'plain']));
    if (items.some(([t, f]) => PLACEHOLDER.test(t || '') || PLACEHOLDER.test(rendered(t, f)))) warnings.push({ where, go, text: 'Contains placeholder text (TODO, TBD, lorem ipsum, [insert …]).' });
    // Starter library and starter project prompts.
    const n = items.reduce((sum, [t, f]) => sum + Math.max(countPrompts(t || ''), countPrompts(rendered(t, f))), 0);
    if (n) warnings.push({ where, go, text: `${n} unfilled [[…]] prompt${n > 1 ? 's' : ''}: replace ${n > 1 ? 'each' : 'it'} with what you observed, or delete ${n > 1 ? 'them' : 'it'}.` });
  };
  tokenWarning(warnings, 'Details & cover', 'details', [['Report title', p.title], ['Subtitle', p.subtitle], ['Client', p.client],
    ['Tester', p.testerName], ['Organisation', p.organisation], ['Report version', p.reportVersion], ['Classification', p.classification],
    ['Engagement ID', p.engagementId], ['Scope', p.scope, p.reportFormats?.scope], ['Executive summary', p.executiveSummary, p.reportFormats?.executiveSummary], ['Rating method', p.ratingMethod?.text, p.reportFormats?.ratingMethod],
    ...(p.customSections ?? []).flatMap((c) => [['Custom sections', c.title], ['Custom sections', c.text, c.format]]),
    ...p.engagement.rows.flatMap((r) => [['Engagement details', r.label], ['Engagement details', r.value, r.source === 'custom' ? r.format : 'plain']])]);
  tokenWarning(warnings, 'Sections & scoring', 'layout', [['Finding ID prefix', p.findingPrefix],
    ...Object.values(p.labels ?? {}).map((v) => ['Labels', v]),
    ...[...p.sections.report, ...p.sections.finding].map((x) => ['Section names', x.label])]);
  const rf = p.reportFormats ?? {};
  scan('Details & cover', 'details', [p.title, p.subtitle, p.client, [p.scope, rf.scope], [p.executiveSummary, rf.executiveSummary], [p.ratingMethod?.text, rf.ratingMethod],
    ...(p.customSections ?? []).flatMap((c) => [c.title, [c.text, c.format]]),
    ...p.engagement.rows.flatMap((r) => [r.label, [r.value || '', r.source === 'custom' ? r.format : 'plain']])]);

  // A custom CVSS label naming another version than the report's: shown with the report's
  // version beside it, never rewritten; the author decides.
  const stale = mode.includes('cvss') ? staleCvssLabel(p.labels.cvss, reportCvssVersion(doc)) : null;
  if (stale) warnings.push({ where: 'Sections & scoring', go: 'layout', text: `The CVSS label "${p.labels.cvss}" names CVSS ${stale}, but this report uses CVSS ${reportCvssVersion(doc)}. The report shows the label with CVSS ${reportCvssVersion(doc)} beside it; edit the label if that reads wrong.` });

  const prefix = resolveFindingPrefix(p);
  const label = (key) => p.sections.finding.find((s) => s.key === key).label;
  doc.findings.forEach((f, i) => {
    const where = `${prefix}-${i + 1} ${f.title || '(untitled)'}`;
    if (!f.title.trim()) warnings.push({ where, go: f.id, text: 'Title is empty.' });
    if (mode !== 'cvss' && f.rating === null) warnings.push({ where, go: f.id, text: `${mode.startsWith('risk') ? p.labels.risk : p.labels.severity} is not set (exported as ${p.labels.unscored}).` });
    if (mode.endsWith('cvss') && f.cvss === null) warnings.push({ where, go: f.id, text: `No CVSS vector (exported as ${p.labels.unscored}).` });
    // A score in another CVSS version than the report's must be rescored or cleared: the report
    // would otherwise mix scores that cannot be compared. The CSV always holds CVSS scores.
    if (f.cvss && cvssVersion(f.cvss) !== reportCvssVersion(doc)) {
      // The outputs that refuse are the ones that carry CVSS (cvssExportProblem): all of them when
      // the report shows CVSS, only the CSV when it does not.
      warnings.push({ where, go: f.id, stops: mode.endsWith('cvss') ? ['word', 'pdf', 'markdown', 'csv'] : ['csv'], text: mode.endsWith('cvss')
        ? `CVSS ${reportCvssVersion(doc)} assessment pending (it has a CVSS ${cvssVersion(f.cvss)} score). Apply a CVSS ${reportCvssVersion(doc)} assessment or clear its score.`
        : `Has a CVSS ${cvssVersion(f.cvss)} vector, but this report uses CVSS ${reportCvssVersion(doc)}. CVSS is hidden in the report; rescore or clear it.` });
    }
    if (enabled('finding', 'assets') && !(f.affectedAssets || []).length) warnings.push({ where, go: f.id, text: `${label('assets')} is empty.` });
    for (const key of ['description', 'impact', 'recommendation']) {
      if (enabled('finding', key) && !(f[key] || '').trim()) warnings.push({ where, go: f.id, text: `${label(key)} is empty.` });
    }
    const refs = screenshotRefs(f);
    const shown = refs.filter((r) => enabled('finding', r.where));
    if (!shown.length && (enabled('finding', 'details') || enabled('finding', 'evidence'))) warnings.push({ where, go: f.id, text: 'No screenshots.' });
    for (const key of ['details', 'evidence']) {
      const n = refs.filter((r) => r.where === key).length;
      if (n && !enabled('finding', key)) warnings.push({ where, go: f.id, text: `${n} screenshot${n > 1 ? 's are' : ' is'} in ${label(key)}, which is hidden in the report, so ${n > 1 ? 'they are' : 'it is'} not exported.` });
    }
    for (const { imageId: id } of refs) {
      const im = images.get(id);
      if (!im) warnings.push({ where, go: f.id, stops: ['word', 'pdf', 'markdown'], text: `Screenshot ${id} is missing from the project.` });
      else if (!im.caption.trim()) warnings.push({ where, go: f.id, text: `Screenshot ${id} has no caption.` });
    }
    const detailsText = (f.details || []).filter((b) => b.type === 'text').map((b) => b.text);
    const references = f.references || [];
    // v9: the finding's own sections, hidden ones too (they can be shown later).
    const ownTitle = (id) => (p.findingCustomSections ?? []).find((c) => c.id === id)?.title ?? 'own section';
    const own = Object.entries(f.sectionText ?? {});
    // v10: part text, hidden sections too, labelled "Section › Part".
    const sectionTitle = (key) => (key.startsWith('fsec-') ? ownTitle(key.slice(5)) : label(key));
    const partTitle = (key, id) => (p.sectionParts?.[key] ?? []).find((c) => c.id === id)?.title ?? 'sub-section';
    const partValues = Object.entries(f.partText ?? {}).flatMap(([key, map]) => Object.entries(map ?? {}).map(([id, v]) => [`${sectionTitle(key)} › ${partTitle(key, id)}`, v.text, v.format]));
    // A part's title prints wherever the part has text, so it is checked as printed text too.
    const printedTitles = Object.entries(f.partText ?? {}).flatMap(([key, map]) => Object.entries(map ?? {}).filter(([, v]) => v.text.trim()).map(([id]) => [`${sectionTitle(key)} › sub-section name`, partTitle(key, id)]));
    tokenWarning(warnings, where, f.id, [['Title', f.title], ['Vulnerability type', f.vulnerabilityType], ...(f.affectedAssets || []).map((a) => [label('assets'), a]),
      ...['description', 'impact', 'threat', 'recommendation'].map((k) => [label(k), f[k], f.formats?.[k]]), ...(f.details || []).filter((b) => b.type === 'text').map((b) => [label('details'), b.text, b.format]),
      ...refs.map((r) => ['captions', images.get(r.imageId)?.caption]), ...references.flatMap((r) => [[label('references'), r.title], [label('references'), r.url]]),
      ...own.map(([id, v]) => [ownTitle(id), v.text, v.format]), ...partValues, ...printedTitles]);
    const fmt = (k) => f.formats?.[k] ?? 'plain';
    scan(where, f.id, [f.title, f.vulnerabilityType ?? '', ...(f.affectedAssets || []), [f.description, fmt('description')],
      ...(f.details || []).filter((b) => b.type === 'text').map((b) => [b.text, b.format]), [f.impact, fmt('impact')], [f.threat, fmt('threat')], [f.recommendation, fmt('recommendation')],
      ...refs.map((r) => images.get(r.imageId)?.caption), ...references.flatMap((r) => [r.title, r.url]), ...own.map(([, v]) => [v.text, v.format]), ...partValues.map(([, text, format]) => [text, format]), ...printedTitles.map(([, t]) => t)]);
    // Duplicates are allowed (rule 18) but are usually a slip.
    const seen = new Set();
    const dup = references.filter((r) => { const k = `${r.title}\n${r.url}`; if (seen.has(k)) return true; seen.add(k); return false; }).length;
    if (dup) warnings.push({ where, go: f.id, text: `${dup} duplicate reference${dup > 1 ? 's' : ''} in ${label('references')}.` });
  });
  return warnings;
}
