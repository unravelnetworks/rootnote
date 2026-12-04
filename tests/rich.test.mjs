// Formatted text: the fixed examples agreed for schema 9 (work/claude/219), round trips
// through Rootnote's own Markdown, source offsets and hostile input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRich, richToPlain, richToMarkdown, richMeaning, richIsEmpty } from '../src/app/rich.js';

const T = (text) => ({ type: 'text', text });
const meaning = (s) => richMeaning(parseRich(s));
const para = (...inlines) => ({ blocks: [{ type: 'para', inlines }] });

const rows = [
  // [#, source, meaning, plain, markdown]
  [1, 'The token **expires** never.', para(T('The token '), { type: 'bold', children: [T('expires')] }, T(' never.')), 'The token expires never.', 'The token **expires** never.'],
  [2, '2 * 3 = 6', para(T('2 * 3 = 6')), '2 * 3 = 6', '2 \\* 3 = 6'],
  [3, '**open', para(T('**open')), '**open', '\\*\\*open'],
  [4, 'snake_case_name', para(T('snake_case_name')), 'snake_case_name', 'snake\\_case\\_name'],
  [5, 'un*believ*able', para(T('un'), { type: 'italic', children: [T('believ')] }, T('able')), 'unbelievable', 'un*believ*able'],
  [6, '`a **b** c`', para({ type: 'code', text: 'a **b** c' }), 'a **b** c', '`a **b** c`'],
  [7, '** x**', para(T('** x**')), '** x**', '\\*\\* x\\*\\*'],
  [8, '**bold *both***', para({ type: 'bold', children: [T('bold '), { type: 'italic', children: [T('both')] }] }), 'bold both', '**bold *both***'],
  [9, '***a *b* c***', para(T('***a *b* c***')), '***a *b* c***', '\\*\\*\\*a \\*b\\* c\\*\\*\\*'],
  [10, '### Steps\n1. Log in\n5. Reset', { blocks: [{ type: 'heading', inlines: [T('Steps')] }, { type: 'list', ordered: true, items: [[T('Log in')], [T('Reset')]] }] }, 'Steps\n\n1. Log in\n2. Reset', '### Steps\n\n1. Log in\n2. Reset'],
  [11, '- a\n  - b', { blocks: [{ type: 'list', ordered: false, items: [[T('a')]] }, { type: 'para', inlines: [T('  - b')] }] }, '- a\n\n  - b', '- a\n\n  \\- b'],
  [12, 'line one\nline two', para(T('line one'), { type: 'br' }, T('line two')), 'line one\nline two', 'line one\\\nline two'],
  [13, '### ', { blocks: [] }, '', ''],
  [14, '- ', { blocks: [] }, '', ''],
  [15, '[link](http://x)', para(T('[link](http://x)')), '[link](http://x)', '\\[link\\](http://x)'],
  [16, '<b>x</b>', para(T('<b>x</b>')), '<b>x</b>', '\\<b\\>x\\</b\\>'],
  [17, '\\*not italic\\*', para(T('*not italic*')), '*not italic*', '\\*not italic\\*'],
  [18, '=SUM(A1)', para(T('=SUM(A1)')), '=SUM(A1)', '=SUM(A1)'],
  [20, '# Title', para(T('# Title')), '# Title', '\\# Title'],
];

for (const [n, src, want, plain, md] of rows) {
  test(`example ${n}: ${JSON.stringify(src)}`, () => {
    const tree = parseRich(src);
    assert.deepEqual(richMeaning(tree), want);
    assert.equal(richToPlain(tree), plain);
    assert.equal(richToMarkdown(tree), md);
    assert.deepEqual(meaning(md), want, 'parsing the exported Markdown gives the same content');
  });
}

test('example 19: a long run of asterisks is literal and linear', () => {
  const src = '*'.repeat(100000);
  const t0 = performance.now();
  const tree = parseRich(src);
  assert.ok(performance.now() - t0 < 500);
  assert.deepEqual(richMeaning(tree), para(T(src)));
  assert.deepEqual(meaning(richToMarkdown(tree)), para(T(src)));
});

test('hostile input stays bounded: many delimiter pairs, deep nesting, many backticks', () => {
  for (const src of ['*a '.repeat(20000), '**'.repeat(30000) + 'x', '`'.repeat(50000), '_a_ '.repeat(10000), '\\'.repeat(40001), '*'.repeat(3) + 'x' + '_'.repeat(3)]) {
    const t0 = performance.now();
    const tree = parseRich(src);
    assert.ok(performance.now() - t0 < 1000, `slow on ${src.slice(0, 12)}…`);
    const plain = richToPlain(tree);
    assert.ok(plain.length <= src.length * 4);
    assert.deepEqual(meaning(richToMarkdown(tree)), richMeaning(tree));
  }
});

test('escapes: any ASCII punctuation, before block prefixes too; other backslashes stay', () => {
  assert.deepEqual(meaning('\\- a'), para(T('- a')));
  assert.deepEqual(meaning('\\### a'), para(T('### a')));
  assert.deepEqual(meaning('1\\. a'), para(T('1. a')));
  assert.deepEqual(meaning('C:\\Users\\x'), para(T('C:\\Users\\x')));
  assert.deepEqual(meaning('a \\. b'), para(T('a . b')));
});

test('hard breaks: a trailing backslash is a break and is not shown; an escaped one stays', () => {
  // Codex 220: a backslash-only line between two lines is two breaks in one paragraph.
  const src = 'a\n\\\nb';
  assert.deepEqual(meaning(src), para(T('a'), { type: 'br' }, { type: 'br' }, T('b')));
  assert.equal(richToMarkdown(parseRich(src)), 'a\\\n\\\nb');
  assert.deepEqual(meaning(richToMarkdown(parseRich(src))), meaning(src));
  assert.deepEqual(meaning('one\\\ntwo'), para(T('one'), { type: 'br' }, T('two')));
  assert.deepEqual(meaning('one\\\\\ntwo'), para(T('one\\'), { type: 'br' }, T('two')));
  assert.deepEqual(meaning('only\\'), para(T('only\\')));
});

test('code spans: longer delimiters for backticks inside; unclosed stays literal', () => {
  assert.deepEqual(meaning('``a ` b``'), para({ type: 'code', text: 'a ` b' }));
  assert.deepEqual(meaning('`` `x` ``'), para({ type: 'code', text: '`x`' }));
  assert.deepEqual(meaning('`open'), para(T('`open')));
  for (const code of ['a ` b', '`x`', '``', 'a```b', ' padded ']) {
    const tree = { blocks: [{ type: 'para', inlines: [{ type: 'code', text: code }] }] };
    const back = meaning(richToMarkdown(tree));
    const flat = (m) => m.blocks[0].inlines.map((n) => n.text).join('');
    assert.equal(flat(back), code, `code ${JSON.stringify(code)} keeps its text`);
  }
});

test('lists: bullets and numbers make separate lists; numbering restarts; one level', () => {
  const m = meaning('- a\n* b\n1. c\n2. d\ntext\n3. e');
  assert.deepEqual(m.blocks.map((b) => b.type + (b.ordered ? '+' : '')), ['list', 'list+', 'para', 'list+']);
  assert.equal(richToPlain(parseRich('7. x\n9. y')), '1. x\n2. y');
});

test('line endings: CRLF and CR parse like LF; offsets index the stored text', () => {
  const src = 'Hi **Acme**\r\nBye\rnow';
  const tree = parseRich(src);
  assert.deepEqual(richMeaning(tree), meaning('Hi **Acme**\nBye\nnow'));
  const texts = [];
  const walk = (list) => list.forEach((n) => n.type === 'text' ? texts.push(n) : n.children && walk(n.children));
  walk(tree.blocks[0].inlines);
  for (const n of texts.filter((x) => x.raw)) assert.equal(src.slice(n.start, n.end), n.text);
  assert.ok(texts.some((n) => n.text === 'Acme' && src.slice(n.start, n.end) === 'Acme'));
});

test('escaped text is not raw, so a name is never replaced inside an escape', () => {
  const tree = parseRich('A\\*B Corp');
  const t = tree.blocks[0].inlines;
  assert.equal(t.map((n) => n.text).join(''), 'A*B Corp');
  assert.ok(t.some((n) => !n.raw && n.text === '*'));
});

test('empty: only blank headings, items or spaces render nothing; other blocks stay', () => {
  assert.equal(richIsEmpty(parseRich('### \n- \n   ')), true);
  assert.equal(richToPlain(parseRich('### \nKept')), 'Kept');
  assert.equal(richIsEmpty(parseRich('`  `')), true);
});

test('random sources: exported Markdown always parses back to the same content', () => {
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const alphabet = ['*', '**', '***', '_', '__', '`', '``', '```', String.fromCharCode(92), ' ', 'a', 'b', '-', '#', '1.', '\n', '\n\n', '\r\n', '### ', '- ', '* ', '2. ', '[', '<', '.', '!', 'x y', '  ', '\t'];
  for (let k = 0; k < 20000; k++) {
    let src = '';
    for (let j = rnd(24); j >= 0; j--) src += alphabet[rnd(alphabet.length)];
    const m = meaning(src);
    const md = richToMarkdown(parseRich(src));
    assert.deepEqual(meaning(md), m, `source ${JSON.stringify(src)} -> ${JSON.stringify(md)}`);
    assert.equal(richToPlain(parseRich(md)), richToPlain(parseRich(src)));
  }
});
