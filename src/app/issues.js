// Validation messages for people (maturity review 255, 252 pattern). The checks report a path
// ("findings[2].details") and a message; this names the place the way the user sees it
// ("Finding 3 "Title", Additional details"), using the file's own titles and section names when
// it can read them. Places come from the path only; the one advice line looks for the limit
// wording. Nothing here decides whether a file may open or be repaired: that stays with the checks.

const FIELD_LABELS = {
  title: 'Title', id: 'ID', rating: 'Rating', cvss: 'CVSS', status: 'Status', cwe: 'CWE', vulnerabilityType: 'Vulnerability type',
  affectedAssets: 'Affected assets', assets: 'Affected assets', description: 'Description', details: 'Additional details',
  impact: 'Impact', threat: 'Threat', recommendation: 'Recommendations', evidence: 'Evidence', references: 'References',
  formats: 'Text formats', sectionText: 'Your own sections', partText: 'Sub-sections',
};
const PROJECT_LABELS = {
  nextImageNumber: 'Screenshot counter', nextFindingNumber: 'Finding counter', sectionParts: 'Sub-sections',
  sectionTemplates: 'Starting text', findingCustomSections: 'Your own finding sections', customSections: 'Your own report sections',
  engagement: 'Engagement details', sections: 'Sections', labels: 'Words the report uses', scoring: 'Scoring', cover: 'Cover',
  branding: 'Branding', title: 'Report title', client: 'Client', executiveSummary: 'Executive summary', scope: 'Scope',
  ratingMethod: 'How findings are rated', logoImageId: 'Logo',
};

const quote = (s) => `"${s.length > 60 ? `${s.slice(0, 59)}…` : s}"`;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Names for the sections of this file: built-in labels, own sections and sub-sections. */
function namesFrom(data) {
  const p = isObject(data?.project) ? data.project : {};
  const sectionLabel = new Map();
  for (const s of Array.isArray(p.sections?.finding) ? p.sections.finding : []) {
    if (isObject(s) && typeof s.key === 'string' && typeof s.label === 'string' && s.label.trim()) sectionLabel.set(s.key, s.label.trim());
  }
  for (const c of Array.isArray(p.findingCustomSections) ? p.findingCustomSections : []) {
    if (isObject(c) && typeof c.id === 'string' && typeof c.title === 'string') sectionLabel.set(`fsec-${c.id}`, c.title);
  }
  const section = (key) => sectionLabel.get(key) ?? (key === 'affectedAssets' ? sectionLabel.get('assets') : null) ?? FIELD_LABELS[key]
    ?? (key.startsWith('fsec-') ? 'one of your own sections' : key);
  const part = (key, id) => {
    const list = isObject(p.sectionParts) && Array.isArray(p.sectionParts[key]) ? p.sectionParts[key] : [];
    const found = list.find((x) => isObject(x) && x.id === id && typeof x.title === 'string');
    return found ? `sub-section ${quote(found.title)}` : 'a sub-section';
  };
  return { section, part };
}

/** The place a path points to, in the user's words. */
function place(path, data, names) {
  const steps = path.match(/[^.[\]]+|\[\d+\]/g) ?? [];
  const index = (s) => (/^\[\d+\]$/.test(s ?? '') ? Number(s.slice(1, -1)) : null);
  const [head, second, ...rest] = steps;
  if ((head === 'findings' || head === 'entries') && index(second) !== null) {
    const i = index(second);
    const list = head === 'findings' ? data?.findings : data?.entries;
    const item = Array.isArray(list) && isObject(list[i]) ? list[i] : null;
    const title = typeof item?.title === 'string' && item.title.trim() ? ` ${quote(item.title.trim())}` : '';
    const who = `${head === 'findings' ? 'Finding' : 'Library entry'} ${i + 1}${title}`;
    const [field, a, b] = rest;
    if (!field) return who;
    if (field === 'sectionText' && a) return `${who}, ${names.section(`fsec-${a}`)}`;
    if (field === 'partText' && a) return `${who}, ${names.section(a)}${b ? `, ${names.part(a, b)}` : ''}`;
    if (field === 'formats' && a) return `${who}, ${names.section(a)} (text format)`;
    if (field === 'details' && index(a) !== null) return `${who}, ${names.section('details')}, block ${index(a) + 1}`;
    return `${who}, ${names.section(field)}`;
  }
  if (head === 'project' && second) {
    const label = PROJECT_LABELS[second] ?? second;
    if (second === 'sectionParts' || second === 'sectionTemplates') {
      const key = rest[0];
      return key ? `${label} of ${names.section(key)}${rest[1] === 'parts' && rest[2] ? `, ${names.part(key, rest[2])}` : ''}` : label;
    }
    if (second === 'engagement' && rest[0] === 'rows' && index(rest[1]) !== null) return `Engagement details, row ${index(rest[1]) + 1}`;
    if ((second === 'customSections' || second === 'findingCustomSections') && index(rest[0]) !== null) return `${label}, number ${index(rest[0]) + 1}`;
    return label;
  }
  if (head === 'images' && index(second) !== null) {
    const im = Array.isArray(data?.images) ? data.images[index(second)] : null;
    return `Screenshot ${typeof im?.id === 'string' ? im.id : index(second) + 1}`;
  }
  if (head === 'file') return 'The file';
  return path;
}

/** Large character counts and limits with thousands separators, so "59072 characters" reads as
 * "59,072 characters". Other numbers, such as a quoted name or an id, keep their digits. */
const readable = (message) => message.split(/("[^"]*")/).map((piece, i) => (i % 2 ? piece
  : piece.replace(/(?<![\w-])\d{5,}(?= characters\b)|(?<=\blimit is )\d{5,}\b/g, (n) => Number(n).toLocaleString('en')))).join('');

/**
 * People-facing versions of check messages ("path: message"). data is the parsed file, when it
 * could be parsed, for titles and section names; a message without a path is kept as it is.
 */
export function describeIssues(errors, data = null) {
  const names = namesFrom(data);
  return errors.map((e) => {
    const m = /^([A-Za-z][\w-]*(?:\[\d+\]|\.[\w-]+)*): ([\s\S]*)$/.exec(String(e));
    return m ? `${place(m[1], data, names)}: ${readable(m[2])}` : readable(String(e));
  });
}

/** Whether any check refused text for being over a character limit (to suggest what to do). */
export const overTextLimit = (errors) => errors.some((e) => /characters; the limit is \d+|(?:more|longer) than \d+ characters/.test(String(e)));
