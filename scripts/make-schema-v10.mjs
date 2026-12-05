// Generates schema/project.v10.schema.json from the frozen v9 schema: parts (project.sectionParts),
// starter text (project.sectionTemplates) and each finding's part text (finding.partText).
// Run once when the format changes: node scripts/make-schema-v10.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const v9 = JSON.parse(readFileSync(new URL('../schema/project.v9.schema.json', import.meta.url), 'utf8'));
const s = structuredClone(v9);
const ID = '^(?!(?:__proto__|constructor|prototype)$)[A-Za-z][A-Za-z0-9_]{0,23}$';
const KEY = `^(?:description|impact|threat|recommendation|fsec-(?!(?:__proto__|constructor|prototype)$)[A-Za-z][A-Za-z0-9_]{0,23})$`;
const value = { type: 'object', additionalProperties: false, required: ['text', 'format'], properties: { text: { $ref: '#/$defs/text' }, format: { $ref: '#/$defs/textFormat' } } };

s.$id = 'urn:fieldnote:project:10';
s.title = 'Fieldnote project file, schemaVersion 10';
s.properties.schemaVersion = { const: 10 };
s.$defs.textValue = value;
s.$defs.partId = { type: 'string', pattern: ID };

const project = s.properties.project;
project.properties.sectionParts = {
  type: 'object', propertyNames: { pattern: KEY },
  additionalProperties: {
    type: 'array', maxItems: 8,
    items: { type: 'object', additionalProperties: false, required: ['id', 'title'], properties: { id: { $ref: '#/$defs/partId' }, title: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[^\u0000-\u001f\u007f]*$' } } },
  },
};
project.properties.sectionTemplates = {
  type: 'object', propertyNames: { pattern: KEY },
  additionalProperties: {
    type: 'object', additionalProperties: false,
    properties: { opening: { $ref: '#/$defs/textValue' }, parts: { type: 'object', propertyNames: { pattern: ID }, additionalProperties: { $ref: '#/$defs/textValue' } } },
  },
};
project.required = [...project.required, 'sectionParts', 'sectionTemplates'];

const finding = s.properties.findings.items;
finding.properties.partText = {
  type: 'object', propertyNames: { pattern: KEY },
  additionalProperties: { type: 'object', propertyNames: { pattern: ID }, additionalProperties: { $ref: '#/$defs/textValue' } },
};
finding.required = [...finding.required, 'partText'];

const rule7 = "(7) schemaVersion > 9 is refused as 'newer'. schemaVersion 1, 2, 3, 4, 5, 6, 7 or 8 is validated against its own frozen schema and migrated step by step";
if (!s.$comment.includes(rule7)) throw new Error('rule 7 text changed in the v9 schema');
s.$comment = s.$comment.replace(rule7, "(7) schemaVersion > 10 is refused as 'newer'. schemaVersion 1, 2, 3, 4, 5, 6, 7, 8 or 9 is validated against its own frozen schema and migrated step by step")
  + ' (27) Parts: project.sectionParts is required, an object whose keys are only description, impact, threat, recommendation or fsec-<id> of a defined finding custom section, each a list of at most 8 parts {id, title}; at most 40 parts in all. Part ids follow the custom section id rule (a letter, then up to 23 letters, digits or _; not __proto__, constructor or prototype), are unique within their section and never change on rename or move. Titles are 1-80 characters, trimmed, contain no control characters (tab and delete included), and are unique within their section ignoring case. An empty list and a missing key both mean no parts. Parts are one layout for every finding: a part is printed under its section, after the section\'s own text, as a sub-heading followed by its text; empty parts are not printed, and a section whose own text and parts are all empty is not printed. Deleting a finding custom section removes its parts, part text and starter text.'
  + ' (28) finding.partText is required: an object whose keys are sections with parts and whose values map part ids of that section to exactly {text, format} (format plain, code or rich); no other key. In one finding, a section\'s own text (the description, impact, threat or recommendation field, or the sectionText value of a finding custom section) and all its part texts total at most 20000 UTF-16 units; the own texts and part texts of all finding custom sections total at most 120000 (rule 25). Hidden sections and hidden values count.'
  + ' (29) Starter text: project.sectionTemplates is required, an object whose keys are sections with parts as in rule 27 and whose values are {opening?, parts?}: opening and each part value are exactly {text, format}, parts maps part ids of that section. One section\'s starter text (opening plus parts) totals at most 20000 UTF-16 units; all starter text at most 120000. Starter text is copied into a new blank finding only; it is never printed by itself and never changes existing findings.';

writeFileSync(new URL('../schema/project.v10.schema.json', import.meta.url), JSON.stringify(s, null, 2) + '\n');
console.log('schema/project.v10.schema.json written');
