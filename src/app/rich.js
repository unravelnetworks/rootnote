// Formatted ("rich") text: a small, fixed subset of Markdown, parsed once into a tree that
// every output renders (editor preview, print, Word, Markdown, CSV and copied text).
// Supported: paragraphs (a single newline is a line break), "### " sub-headings, "- " or
// "* " bullets, "1. " numbered items (one level), **bold**, *italic* or _italic_, `code`,
// and backslash escapes of ASCII punctuation. Anything else stays literal text: links,
// images, HTML, tables, other headings, quotes, fences. Pure: no DOM.
//
// Tree: { blocks: [ {type:'para', inlines} | {type:'heading', inlines}
//                 | {type:'list', ordered, items:[inlines]} ] }
// Inline: {type:'text', text, start, end, raw} | {type:'bold', children}
//       | {type:'italic', children} | {type:'code', text} | {type:'br'}
// start/end index the stored source (UTF-16, before line-ending normalisation); raw is true
// when text equals source.slice(start, end), so a name can be replaced there safely.

const PUNCT = /[!-\/:-@\[-`{-~]/;
const SPACE = /\s/;
const MAX_DELIMS = 64;
const HEADING = /^### /;
const BULLET = /^[-*] /;
const NUMBER = /^\d{1,3}\. /;
const BLANK = /^[ \t]*$/;

/** Splits the source into lines with their offsets; CRLF, CR and LF all end a line. */
function lines(source) {
  const out = [];
  let at = 0;
  const re = /\r\n|\r|\n/g;
  let m;
  while ((m = re.exec(source))) { out.push({ text: source.slice(at, m.index), start: at }); at = m.index + m[0].length; }
  out.push({ text: source.slice(at), start: at });
  return out;
}

export function parseRich(source) {
  const blocks = [];
  let para = null;
  let list = null;
  const end = () => { para = null; list = null; };
  for (const line of lines(String(source ?? ''))) {
    const t = line.text;
    if (BLANK.test(t)) { end(); continue; }
    let m;
    if (HEADING.test(t)) {
      end();
      blocks.push({ type: 'heading', inlines: inline(t.slice(4), line.start + 4) });
    } else if ((m = BULLET.exec(t) || NUMBER.exec(t))) {
      para = null;
      const ordered = m[0] !== '- ' && m[0] !== '* ';
      if (!list || list.ordered !== ordered) { list = { type: 'list', ordered, items: [] }; blocks.push(list); }
      list.items.push(inline(t.slice(m[0].length), line.start + m[0].length));
    } else {
      list = null;
      if (!para) { para = { type: 'para', inlines: [], last: null }; blocks.push(para); }
      else {
        // An unescaped backslash ending the previous line marks the break; it is not shown.
        const prev = para.inlines[para.inlines.length - 1];
        if (prev?.type === 'text' && prev.trailingBackslash) {
          prev.text = prev.text.slice(0, -1); prev.end -= 1;
          if (!prev.text) para.inlines.pop();
        }
        // A break before any visible text shows nothing.
        if (para.inlines.length) para.inlines.push({ type: 'br' });
      }
      para.inlines.push(...inline(t, line.start));
    }
  }
  for (const b of blocks) if (b.type === 'para') { delete b.last; for (const n of b.inlines) delete n.trailingBackslash; }
  return { blocks };
}

/** Inline parse of one line. `base` is the line's offset in the source. */
function inline(s, base) {
  // 1. Tokens: escapes, code spans, delimiter runs, text.
  const toks = [];
  let i = 0;
  let text = '';
  let textStart = 0;
  const flush = (to) => { if (text) toks.push({ k: 'text', text, start: base + textStart, end: base + to, raw: true }); text = ''; };
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length && PUNCT.test(s[i + 1])) {
      flush(i);
      toks.push({ k: 'text', text: s[i + 1], start: base + i, end: base + i + 2, raw: false });
      i += 2; textStart = i; continue;
    }
    if (c === '`') {
      let n = 1; while (s[i + n] === '`') n++;
      if (n <= 3) {
        // Closes only on a run of exactly n backticks.
        let j = i + n, close = -1;
        while (j < s.length) {
          if (s[j] === '`') { let r = 1; while (s[j + r] === '`') r++; if (r === n) { close = j; break; } j += r; } else j++;
        }
        if (close >= 0) {
          flush(i);
          let body = s.slice(i + n, close);
          if (body.length > 1 && body.startsWith(' ') && body.endsWith(' ') && body.trim()) body = body.slice(1, -1);
          toks.push({ k: 'code', text: body, start: base + i, end: base + close + n });
          i = close + n; textStart = i; continue;
        }
      }
      if (!text) textStart = i;
      text += s.slice(i, i + n); i += n; continue;
    }
    if (c === '*' || c === '_') {
      let n = 1; while (s[i + n] === c) n++;
      flush(i);
      const before = i > 0 ? s[i - 1] : ' ', after = i + n < s.length ? s[i + n] : ' ';
      const left = !SPACE.test(after) && (!PUNCT.test(after) || SPACE.test(before) || PUNCT.test(before));
      const right = !SPACE.test(before) && (!PUNCT.test(before) || SPACE.test(after) || PUNCT.test(after));
      const open = n <= 3 && (c === '*' ? left : left && (!right || PUNCT.test(before)));
      const close = n <= 3 && (c === '*' ? right : right && (!left || PUNCT.test(after)));
      toks.push({ k: 'delim', ch: c, n, orig: n, open, close, start: base + i, end: base + i + n });
      i += n; textStart = i; continue;
    }
    if (!text) textStart = i;
    text += c; i++;
  }
  flush(s.length);
  // A raw backslash at the very end was not an escape (nothing follows it on this line).
  const lastTok = toks[toks.length - 1];
  if (lastTok?.k === 'text' && lastTok.raw && lastTok.text.endsWith('\\')) lastTok.trailingBackslash = true;

  // 2. Emphasis: CommonMark's delimiter algorithm without its "rule of 3" (simpler, and
  // what Rootnote exports always parses back the same), bounded by MAX_DELIMS.
  const delims = toks.filter((t) => t.k === 'delim');
  delims.slice(MAX_DELIMS).forEach((d) => { d.open = false; d.close = false; });
  const nodes = toks.map((t) => t);
  for (let ci = 0; ci < nodes.length; ci++) {
    const closer = nodes[ci];
    if (closer.k !== 'delim' || !closer.close) continue;
    while (closer.n > 0) {
      let oi = -1;
      for (let j = ci - 1; j >= 0; j--) {
        const o = nodes[j];
        if (o.k !== 'delim' || !o.open || o.ch !== closer.ch || o.n === 0) continue;
        oi = j; break;
      }
      if (oi < 0) break;
      const opener = nodes[oi];
      const use = opener.n >= 2 && closer.n >= 2 ? 2 : 1;
      const inner = nodes.splice(oi + 1, ci - oi - 1).map(settle);
      const start = opener.end - use;
      const node = { k: 'emph', type: use === 2 ? 'bold' : 'italic', mark: opener.ch, children: inner, start, end: closer.start + use };
      opener.n -= use; opener.end -= use;
      closer.n -= use; closer.start += use;
      nodes.splice(oi + 1, 0, node);
      ci = oi + 2;
      if (opener.n === 0) { nodes.splice(oi, 1); ci--; }
    }
    if (closer.n === 0) { nodes.splice(ci, 1); ci--; }
  }
  return nodes.map(settle).map((n) => limitDepth(n, s, base)).reduce(merge, []);
}

/** Leftover tokens become output inlines: unused delimiters are literal text. */
function settle(t) {
  if (t.k === 'text') { const n = { type: 'text', text: t.text, start: t.start, end: t.end, raw: t.raw }; if (t.trailingBackslash) n.trailingBackslash = true; return n; }
  if (t.k === 'code') return { type: 'code', text: t.text, start: t.start, end: t.end };
  if (t.k === 'delim') return { type: 'text', text: t.ch.repeat(t.n), start: t.start, end: t.start + t.n, raw: true };
  if (t.type === 'text' || t.type === 'code' || t.type === 'br') return t;
  return { type: t.type, mark: t.mark, children: t.children.map(settle), start: t.start, end: t.end };
}

const depth = (n) => (n.type === 'bold' || n.type === 'italic') ? 1 + Math.max(0, ...n.children.map(depth)) : 0;

/** Bold and italic nest one level; a span that would nest deeper is literal, all of it. */
function limitDepth(n, s, base) {
  if (n.type !== 'bold' && n.type !== 'italic') return n;
  if (depth(n) > 2) return { type: 'text', text: literalOf(s.slice(n.start - base, n.end - base)), start: n.start, end: n.end, raw: false };
  return n;
}
/** A literal span shows its characters, with escapes resolved. */
const literalOf = (src) => src.replace(/\\([!-\/:-@\[-`{-~])/g, '$1');

/** Adjacent raw text from contiguous source joins into one node. */
function merge(out, n) {
  const prev = out[out.length - 1];
  if (prev && prev.type === 'text' && n.type === 'text' && prev.raw && n.raw && prev.end === n.start && !prev.trailingBackslash) {
    out[out.length - 1] = { ...prev, text: prev.text + n.text, end: n.end, ...(n.trailingBackslash ? { trailingBackslash: true } : {}) };
  } else out.push(n);
  return out;
}

const inlineText = (list) => list.map((n) => n.type === 'text' || n.type === 'code' ? n.text : n.type === 'br' ? '\n' : inlineText(n.children)).join('');

/** True when nothing visible would be rendered. */
export const richIsEmpty = (tree) => tree.blocks.every((b) => blockIsEmpty(b));
export const blockIsEmpty = (b) => b.type === 'list' ? b.items.every((it) => !inlineText(it).trim()) : !inlineText(b.inlines).trim();
export const itemIsEmpty = (it) => !inlineText(it).trim();

/** Plain text: marks removed, bullets as "- ", numbered items as "1. ", paragraphs apart.
 * Empty headings, items and paragraphs are omitted, as in every other output. */
export function richToPlain(tree) {
  return tree.blocks.filter((b) => !blockIsEmpty(b)).map((b) => {
    if (b.type === 'list') return b.items.filter((it) => !itemIsEmpty(it)).map((it, i) => `${b.ordered ? `${i + 1}.` : '-'} ${inlineText(it)}`).join('\n');
    return inlineText(b.inlines);
  }).join('\n\n');
}

const MD_ESCAPE = /[\\`*_[\]<>|#~]/g;
const escapeText = (t) => t.replace(MD_ESCAPE, '\\$&');

function codeMd(text) {
  for (const n of [1, 2, 3]) {
    const runs = (text.match(/`+/g) ?? []).map((r) => r.length);
    if (runs.includes(n)) continue;
    const pad = text.startsWith('`') || text.endsWith('`') || (text.length > 1 && text.startsWith(' ') && text.endsWith(' ') && text.trim()) ? ' ' : '';
    return '`'.repeat(n) + pad + text + pad + '`'.repeat(n);
  }
  return escapeText(text); // cannot be a code span in this subset: literal text instead
}

function inlinesMd(list) {
  return list.map((n) => {
    if (n.type === 'text') return escapeText(n.text);
    if (n.type === 'code') return codeMd(n.text);
    if (n.type === 'br') return '\\\n'; // an explicit hard break: a backslash ending the line
    // The same mark the author used (`*` or `_`), so the delimiters parse back the same way.
    const mark = (n.mark === '_' ? '_' : '*').repeat(n.type === 'bold' ? 2 : 1);
    return mark + inlinesMd(n.children) + mark;
  }).join('');
}
/** Escapes what would start a block at the beginning of a line. */
const lineStarts = (md) => md.split('\n').map((l) => l.replace(/^(\s*)([-+])(?= |$)/, '$1\\$2').replace(/^(\s*\d{1,3})\.(?= |$)/, '$1\\.')).join('\n');

/** Markdown in Rootnote's subset: parsing it again gives the same content. Inside a larger
 * document a sub-heading can take another level (`headingLevel`, default 3, the subset's own). */
export function richToMarkdown(tree, { headingLevel = 3 } = {}) {
  return tree.blocks.filter((b) => !blockIsEmpty(b)).map((b) => {
    if (b.type === 'heading') return '#'.repeat(Math.min(6, Math.max(1, headingLevel))) + ' ' + inlinesMd(b.inlines);
    if (b.type === 'list') return b.items.filter((it) => !itemIsEmpty(it)).map((it, i) => `${b.ordered ? `${i + 1}.` : '-'} ${inlinesMd(it)}`).join('\n');
    return lineStarts(inlinesMd(b.inlines));
  }).join('\n\n');
}

/** The tree without offsets and with adjacent text joined: what the content means. */
export function richMeaning(tree) {
  const inl = (list) => list.reduce((out, n) => {
    const m = n.type === 'text' ? { type: 'text', text: n.text } : n.type === 'code' ? { type: 'code', text: n.text } : n.type === 'br' ? { type: 'br' } : { type: n.type, children: inl(n.children) };
    const prev = out[out.length - 1];
    if (prev && prev.type === 'text' && m.type === 'text') prev.text += m.text; else out.push(m);
    return out;
  }, []);
  return { blocks: tree.blocks.filter((b) => !blockIsEmpty(b)).map((b) => b.type === 'list'
    ? { type: 'list', ordered: b.ordered, items: b.items.filter((it) => !itemIsEmpty(it)).map(inl) }
    : { type: b.type, inlines: inl(b.inlines) }) };
}
