// People-facing check messages (maturity review 255, 252 pattern): the place is named the way the
// user sees it, with the file's own titles and section names; numbers get separators; a message
// without a path is kept; nothing about opening or repair depends on this.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeIssues, overTextLimit } from '../src/app/issues.js';

const data = {
  project: {
    sections: { finding: [{ key: 'details', label: 'Steps' }, { key: 'impact', label: 'Business impact' }] },
    findingCustomSections: [{ id: 'Ctx1', title: 'Full interaction transcript (part 1 of 3)' }],
    sectionParts: { impact: [{ id: 'Pdemo', title: 'What we showed' }] },
  },
  findings: [{ title: 'One' }, { title: 'Two' }, { title: 'Privilege Escalation via Cache Manipulation in a Multi-Agent Coordination Node' }],
  images: [{ id: 'IMG-0007' }],
};

test("the owner's error reads as a place and a number people use", () => {
  const [a, b] = describeIssues([
    'findings[2].details: text blocks total 59072 characters; the limit is 20000',
    'project.nextImageNumber: is 48, but the highest image id is 49. It must be 50 or higher.',
  ], data);
  assert.equal(a, 'Finding 3 "Privilege Escalation via Cache Manipulation in a Multi-Agen…", Steps: text blocks total 59,072 characters; the limit is 20,000');
  assert.equal(b, 'Screenshot counter: is 48, but the highest image id is 49. It must be 50 or higher.');
});

test('own sections, sub-sections, formats, blocks, starting text and screenshots are named', () => {
  assert.deepEqual(describeIssues([
    'findings[0].sectionText.Ctx1.text: more than 20000 characters',
    'findings[1].partText.impact.Pdemo: must be an object',
    'findings[1].partText.impact: this section and its sub-sections hold 20001 characters; the limit is 20000',
    'findings[0].formats.impact: must be plain, code or rich',
    'findings[0].details[4].text: must be text',
    'project.sectionParts.impact[0].title: two sub-sections are called "x"',
    'project.sectionTemplates.impact.parts.Pdemo: is not one of the section\'s sub-sections',
    'project.engagement.rows[3].value: must be text',
    'images[0].data: is not a PNG or JPEG',
  ], data), [
    'Finding 1 "One", Full interaction transcript (part 1 of 3): more than 20,000 characters',
    'Finding 2 "Two", Business impact, sub-section "What we showed": must be an object',
    'Finding 2 "Two", Business impact: this section and its sub-sections hold 20,001 characters; the limit is 20,000',
    'Finding 1 "One", Business impact (text format): must be plain, code or rich',
    'Finding 1 "One", Steps, block 5: must be text',
    'Sub-sections of Business impact: two sub-sections are called "x"',
    'Starting text of Business impact, sub-section "What we showed": is not one of the section\'s sub-sections',
    'Engagement details, row 4: must be text',
    'Screenshot IMG-0007: is not a PNG or JPEG',
  ]);
});

test('without the file, places still read plainly; messages without a path are kept', () => {
  assert.deepEqual(describeIssues(['findings[2].impact: more than 20000 characters', 'Not a project file (missing format marker).', 'entries[0].title: must be text']),
    ['Finding 3, Impact: more than 20,000 characters', 'Not a project file (missing format marker).', 'Library entry 1, Title: must be text']);
});

test('the advice for text over a limit is offered only for limit messages', () => {
  assert.equal(overTextLimit(['findings[2].details: text blocks total 59072 characters; the limit is 20000']), true);
  assert.equal(overTextLimit(['project.nextImageNumber: is 48, but the highest image id is 49. It must be 50 or higher.']), false);
});

test('more-than and longer-than limits also get the advice', () => {
  assert.equal(overTextLimit(['findings[0].impact: more than 20000 characters']), true);
  assert.equal(overTextLimit(['project.title: longer than 300 characters']), true);
});

test('only character counts and limits get separators; quoted names and ids keep their digits', () => {
  assert.deepEqual(describeIssues(['project.sectionParts.impact[0].title: two sub-sections are called "12345"', 'findings[0].id: "F-123456" is not a finding id']),
    ['Sub-sections of Impact: two sub-sections are called "12345"', 'Finding 1, ID: "F-123456" is not a finding id']);
});

test('nothing inside quotes is reformatted, even text that looks like a count or a limit', () => {
  assert.deepEqual(describeIssues([
    'project.sectionParts.impact[0].title: two sub-sections are called "limit is 12345"',
    'project.sectionParts.impact[1].title: two sub-sections are called "section 12345 characters"',
    'findings[0].details: text blocks total 59072 characters; the limit is 20000',
  ]), [
    'Sub-sections of Impact: two sub-sections are called "limit is 12345"',
    'Sub-sections of Impact: two sub-sections are called "section 12345 characters"',
    'Finding 1, Additional details: text blocks total 59,072 characters; the limit is 20,000',
  ]);
});
