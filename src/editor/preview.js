// Approximate page preview built from the shared report plan (src/export-docx/plan.js).
// Sizes are CSS px at 96 dpi from the plan's
// geometry; screenshot parts show exactly the plan's source rows. Text pagination is
// the browser's, not Word's, so page breaks are approximate and the view says so.
import { h, setRuntimeStyle } from './dom.js';
import { ratingBadge } from '../export-docx/design.js';
import { parseRich } from '../app/rich.js';

const TALL_MODES = [['auto', 'Automatic'], ['split', 'Split into parts'], ['fit', 'Shrink to fit']];

/**
 * Renders `plan` into `host` (which must be in the document, so blocks can be measured).
 * `onTallMode(imageId, mode)` is called when a screenshot's fit/split choice changes;
 * `images` maps image id to the project's image record. `imagesFor`, a Set of image ids,
 * draws only those screenshots (the live page); null draws all.
 *
 * The live page lays out one finding at a time. Each finding after the first starts a new
 * page and findings come last, so a finding's pages depend only on its own content:
 * `only: { findingId, bodyOffset, bodyTotal }` renders just that finding (with the Findings
 * heading when it is the first), numbering its pages from bodyOffset + 1 of bodyTotal (no
 * numbers while they are unknown); `frontOnly` renders everything before the findings.
 * Returns the number of body pages rendered.
 */
export function renderPreview(host, plan, { images, onTallMode, imagesFor = null, only = null, frontOnly = false }) {
  const g = plan.geometry;
  const px = (n) => `${Math.round(n * 100) / 100}px`;
  const assets = new Map(plan.imageAssets.map((im) => [im.id, im]));
  const d = plan.design;
  const pt = (n) => px(n * 96 / 72);
  const pages = h('div', { class: 'pv-pages', style: `--pv-accent: #${d.accent}; --pv-on-accent: #${d.onAccent}; --pv-ink: #${d.ink}; --pv-muted: #${d.muted}; --pv-line: #${d.line}; --pv-soft: #${d.soft}; --pv-label: #${d.labelFill}; --pv-code: #${d.codeFill}; --pv-code-border: #${d.codeBorder}; --pv-body-after: ${pt(d.bodyAfterPt)}; --pv-body-line: ${pt(d.bodyLinePt)}; --pv-code-line: ${pt(d.codeLinePt)}; --pv-h2-before: ${pt(d.heading2BeforePt)}; --pv-h2-after: ${pt(d.heading2AfterPt)}; --pv-caption-after: ${pt(d.captionAfterPt)}; --pv-image-before: ${pt(d.imageBeforePt)}; --pv-image-after: ${pt(d.imageAfterPt)}` });
  // A report that would mix CVSS versions is not printed by any route (the app's button, Ctrl+P
  // or the browser menu): print media shows this notice instead of the pages (style.css).
  const mixed = plan.findings.filter((f) => f.scoring.some((s) => s.mismatch)).length;
  const printBlock = mixed ? h('div', { class: 'pv-print-block', 'data-testid': 'print-block' },
    h('p', {}, `This report was not printed: ${mixed === 1 ? '1 finding is' : `${mixed} findings are`} scored in another CVSS version than the report's. Rescore or clear ${mixed === 1 ? 'its score' : 'their scores'} in Rootnote, then print again.`)) : null;
  host.toggleAttribute('data-print-blocked', !!mixed);
  host.replaceChildren(
    h('p', { class: 'pv-note', 'data-testid': 'preview-note' }, h('strong', {}, 'Approximate pages; check the exported report in Word. '),
      'Screenshot sizes and split parts follow the export settings; where Word breaks text across pages can differ.'),
    ...(printBlock ? [printBlock] : []),
    pages);
  // Print rules for any print of the preview, from the app's button, Ctrl+P or the browser
  // menu: the report's paper size, and page boxes half a millimetre shorter than the paper.
  // In Firefox a box of exactly the paper height spilled onto a blank extra sheet after every
  // A4 page (its PDF sheet is 596 x 842 pt; the exact rounding or fractional-layout cause is
  // not established). Safari on macOS did the same with half a millimetre,
  // so the box is now 2 mm shorter (white space at the foot of the sheet) and each new sheet
  // is started before a page rather than after one (style.css). Content is not clipped, so a
  // real overflow still shows.
  setRuntimeStyle('preview-page', `@page { size: ${px(g.pageWidth)} ${px(g.pageHeight)}; margin: 0; } @media print { .pv-page { height: calc(${px(g.pageHeight)} - 2mm) !important; } }`);

  const logoImg = (logo) => {
    const im = assets.get(logo.imageId);
    return h('img', { class: 'pv-logo', src: im.dataUrl, alt: logo.role === 'clientLogo' ? 'Client logo' : 'Logo', style: `width: ${px(logo.width)}; height: ${px(logo.height)}` });
  };
  // Tester logo on the left, client logo right-aligned, as in the exporter's tab-stop row.
  const logoRow = (logos) => h('div', { class: 'pv-logo-row' },
    ...['testerLogo', 'clientLogo'].map((role) => { const l = logos.find((x) => x.role === role); return l ? logoImg(l) : h('span', {}); }));
  // `literal` (plan: bound engagement rows, asset lines) keeps a leading "- " as text.
  // Rich text from its tree, as text nodes only (never HTML): sub-headings one level below the
  // section heading (`sub`), bold, italic, inline code, line breaks, and lists numbered from 1.
  const inline = (list) => list.flatMap((n) => n.type === 'br' ? [h('br')] : n.type === 'text' ? [n.text.replace(/	/g, '    ')]
    : n.type === 'code' ? [h('code', { class: 'pv-inline-code' }, n.text)] : [h(n.type === 'bold' ? 'strong' : 'em', {}, ...inline(n.children))]);
  const blankInline = (list) => !list.some((n) => (n.type === 'text' || n.type === 'code') ? n.text.trim() : n.children && !blankInline(n.children));
  // The plan's parsed tree when it has one, so the preview shows exactly what the exports use.
  const richNodes = (text, sub, tree) => (tree ?? parseRich(text)).blocks.flatMap((b) => {
    if (b.type === 'heading') return blankInline(b.inlines) ? [] : [h(sub, { class: 'pv-sub' }, ...inline(b.inlines))];
    if (b.type === 'para') return blankInline(b.inlines) ? [] : [h('p', {}, ...inline(b.inlines))];
    const items = b.items.filter((it) => !blankInline(it));
    return items.length ? [h(b.ordered ? 'ol' : 'ul', { class: 'pv-list' }, ...items.map((it) => h('li', {}, ...inline(it))))] : [];
  });
  const paragraphs = (text, format, literal = false, sub = 'h3', tree = null) => {
    if (format === 'rich') return richNodes(text, sub, tree);
    if (format === 'code') return [h('pre', { class: 'pv-code' }, text)];
    return text.split(/\r\n|\r|\n/).map((line) => (!literal && line.startsWith('- ')
      ? h('p', { class: 'pv-bullet' }, '• ', line.slice(2).replace(/\t/g, '    '))
      : h('p', {}, line.replace(/\t/g, '    ') || ' ')));
  };

  // ---- pages ----
  let bodyPages = [];
  function newPage(kind) {
    const header = h('div', { class: 'pv-header', style: `top: ${px(g.headerDistance)}; left: ${px(g.margin.left)}; right: ${px(g.margin.right)}` });
    const footer = h('div', { class: 'pv-footer', style: `bottom: ${px(g.footerDistance)}; left: ${px(g.margin.left)}; right: ${px(g.margin.right)}` });
    const body = h('div', { class: 'pv-body', style: `top: ${px(g.margin.top)}; left: ${px(g.margin.left)}; width: ${px(g.contentWidth)}; height: ${px(g.contentHeight)}` });
    const page = h('div', { class: `pv-page pv-page-${kind}`, style: `width: ${px(g.pageWidth)}; height: ${px(g.pageHeight)}` }, header, body, footer);
    pages.append(page);
    if (kind === 'body') {
      // Without a cover the first body page carries the front logos, so its header has none.
      const logos = bodyPages.length || only ? plan.running.headerLogos : plan.running.firstPageHeaderLogos;
      if (logos.length) header.append(logoRow(logos));
      header.append(h('div', { class: 'pv-running pv-running-title' }, plan.running.title));
      bodyPages.push({ page, footer });
    }
    return body;
  }

  // Places blocks in order; a block that overflows a non-empty page moves to the next one.
  // Headings directly above it move with it (Word's keep-with-next on heading styles).
  // A single block taller than a page stays and overflows visibly (Word would split it).
  let body = null;
  const overflows = () => body.scrollHeight > body.clientHeight + 1;
  /** Moves a block, with the headings just above it, to a new page. */
  function moveToNewPage(block) {
    const moving = [block];
    while (moving[0].previousElementSibling && /^H[1-4]$/.test(moving[0].previousElementSibling.tagName) &&
      body.childElementCount > moving.length + 1) moving.unshift(moving[0].previousElementSibling);
    moving.forEach((b) => b.remove());
    body = newPage('body');
    body.append(...moving);
  }
  function place(block, { newPageBefore = false } = {}) {
    if (!body || (newPageBefore && body.childElementCount)) body = newPage('body');
    body.append(block);
    // A code block taller than the space left continues on the next page between lines, as Word
    // flows it, instead of moving whole to a new page and running past its end.
    if (overflows() && block.matches('pre.pv-code')) { splitCode(block); return; }
    // A table likewise continues between rows, repeating its header row, as Word does.
    if (overflows() && block.matches('table') && block.tBodies.length === 1 && block.tBodies[0].rows.length > 1) { splitTable(block); return; }
    if (overflows() && body.childElementCount > 1) moveToNewPage(block);
    if (overflows()) block.classList.add('pv-overflow');
  }
  /** Keeps on this page as many rows of a table as fit (at least one, or the table moves on with
   * its heading), and continues the rest on new pages under a copy of the header row. A single
   * row taller than a page stays whole and is flagged. */
  function splitTable(table, fresh = false) {
    const rows = [...table.tBodies[0].rows];
    const keep = (k) => { table.tBodies[0].replaceChildren(...rows.slice(0, k)); return !overflows(); };
    const n = largest(rows.length, keep);
    if (n === 0 && !fresh && body.childElementCount > 1) {
      table.tBodies[0].replaceChildren(...rows);
      moveToNewPage(table);
      if (overflows() && rows.length > 1) splitTable(table, true); else if (overflows()) table.classList.add('pv-overflow');
      return;
    }
    const k = Math.max(1, n);
    table.tBodies[0].replaceChildren(...rows.slice(0, k));
    if (overflows()) table.classList.add('pv-overflow');
    if (k >= rows.length) return;
    const next = table.cloneNode(false);
    next.classList.remove('pv-overflow');
    for (const part of table.children) if (part.tagName !== 'TBODY') next.append(part.cloneNode(true));
    next.append(h('tbody', {}, ...rows.slice(k)));
    Object.assign(next.dataset, table.dataset, { continued: '1' });
    body = newPage('body');
    body.append(next);
    if (overflows()) { if (rows.length - k > 1) splitTable(next, true); else next.classList.add('pv-overflow'); }
  }
  /** The largest count in 0..max for which fits(count) holds (fits is monotonic). */
  const largest = (max, fits) => { let lo = 0, hi = max; while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1; } return lo; };
  /** Keeps on this page as many lines of a code block as fit (at least two, or the whole block
   * moves on with its heading), and continues the rest on new pages. A single line taller than a
   * whole page is split between characters. The preview shows every line break as a newline. */
  function splitCode(pre, fresh = false) {
    const lines = pre.textContent.split(/\r\n|\r|\n/);
    const n = largest(lines.length, (k) => { pre.textContent = lines.slice(0, k).join('\n'); return !overflows(); });
    // A first line taller than a whole page would not fit a new page either: it is split here,
    // between characters, when at least two of its rows fit; otherwise it moves on.
    const rows = (k) => { pre.textContent = Array.from(lines[0]).slice(0, k).join(''); return pre.getBoundingClientRect().height; };
    const row = parseFloat(getComputedStyle(pre).lineHeight) || 16;
    const splitHere = n === 0 && rows(Infinity) > body.clientHeight && !(fresh || body.childElementCount === 1)
      && (() => { const chars = Array.from(lines[0]); const k = largest(chars.length, (c) => { pre.textContent = chars.slice(0, c).join(''); return !overflows(); }); return rows(k) >= 2 * row; })();
    if (n < Math.min(2, lines.length) && !fresh && body.childElementCount > 1 && !splitHere) {
      pre.textContent = lines.join('\n');
      moveToNewPage(pre);
      if (overflows()) splitCode(pre, true);
      return;
    }
    let rest, midLine = false;
    if (n === 0) {
      const chars = Array.from(lines[0]);
      const k = Math.max(1, largest(chars.length, (c) => { pre.textContent = chars.slice(0, c).join(''); return !overflows(); }));
      pre.textContent = chars.slice(0, k).join('');
      rest = [chars.slice(k).join(''), ...lines.slice(1)];
      midLine = true;
    } else {
      pre.textContent = lines.slice(0, n).join('\n');
      rest = lines.slice(n);
    }
    if (overflows()) pre.classList.add('pv-overflow');
    if (!rest.length || (rest.length === 1 && midLine && !rest[0])) return;
    pre.classList.add('pv-code-continues');
    const next = h('pre', { class: `pv-code pv-code-continued${midLine ? ' pv-code-midline' : ''}` }, rest.join('\n'));
    Object.assign(next.dataset, pre.dataset);
    body = newPage('body');
    body.append(next);
    if (overflows()) splitCode(next, true);
  }

  // ---- cover or title block (same blocks; the cover adds the logo band) ----
  const m = plan.metadata;
  const front = (cover) => [
    cover ? h('div', { class: 'pv-cover-band' }, logoRow(plan.cover.logos))
      : plan.cover.logos.length ? logoRow(plan.cover.logos) : null,
    h('div', { class: 'pv-title', style: `font-size: ${pt(cover ? d.titlePt : d.compactTitlePt)}` }, m.title),
    m.subtitle ? h('p', { class: 'pv-subtitle', style: `font-size: ${pt(d.subtitlePt)}` }, m.subtitle.replace(/\t/g, '    ')) : null,
    h('div', { class: 'pv-title-rule' }),
    plan.cover.details.length ? h('table', { class: 'pv-cover-details' }, h('tbody', {}, ...plan.cover.details.map((r) => h('tr', {}, h('th', {}, r.label), h('td', {}, r.value))))) : null,
    m.classification ? h('p', { class: cover ? 'pv-classification pv-classification-cover' : 'pv-classification' }, m.classification) : null];
  if (only) { /* one finding: no front matter */ }
  else if (plan.cover.enabled) newPage('cover').append(h('div', { class: 'pv-cover' }, ...front(true)));
  else place(h('div', { class: 'pv-titleblock' }, ...front(false)));

  // ---- report sections ----
  for (const s of only ? [] : plan.reportSections) {
    // Without a cover the title block stands alone: the first section starts a new page.
    // The summary heading is the one target of the back-to-summary links, as in Word, so a
    // return lands above the count tables.
    // In v4 every emitted section heading is a contents target (plan anchor).
    const anchor = s.anchor ?? (s.kind === 'summary' ? plan.summary.anchor : null);
    const heading = () => place(h('h1', anchor ? { id: `pv-${anchor}` } : {}, s.label), { newPageBefore: !!s.pageBreakBefore });
    if (s.kind === 'contents') {
      // Linked list, no page numbers (v4 rule 20); findings are indented under their chapter.
      heading();
      for (const r of plan.contents.rows) place(h('p', { class: `pv-contents pv-contents-${r.depth}` }, ...internalLink(r.anchor, r.text)));
      continue;
    }
    if (s.kind === 'summary') {
      const table = h('table', { class: 'pv-summary', style: `--pv-id-size: ${pt(plan.summary.idFontPt ?? 10)}` },
        h('colgroup', {}, ...plan.summary.columns.map((c) => h('col', c.widthPct ? { style: `width: ${c.widthPct}%` } : {}))),
        h('thead', {}, h('tr', {}, ...plan.summary.columns.map((c) => h('th', {}, c.label)))),
        h('tbody', {}, ...plan.summary.rows.map((r) => h('tr', {}, ...plan.summary.columns.map((c) => h('td', badgeAttrs(r.badges?.[c.key]),
          c.key === 'title'
            ? internalLink(r.anchor, r.values.title || '(untitled)')
            : r.values[c.key] ?? ''))))));
      heading();
      // The finding list first, then the plan's compact count
      // tables: levels across, counts below, Total last.
      place(table);
      // The count tables and the note move as one block, as Word keeps them together.
      const counts = plan.summary.countTables.map((t) =>
        h('table', { class: `pv-counts${t.key === 'status' ? ' pv-counts-status' : ''}`, 'data-distribution': t.key },
          h('thead', {}, h('tr', {}, h('th', { class: 'pv-counts-name' }, t.label), ...t.columns.map((c) => h('th', c.key === 'total' ? { class: 'pv-counts-total' } : badgeAttrs(c.badge), c.label)))),
          h('tbody', {}, h('tr', {}, h('td', { class: 'pv-counts-name' }, t.rowLabel), ...t.columns.map((c) => h('td', c.key === 'total' ? { class: 'pv-counts-total' } : {}, String(c.count)))))));
      const note = plan.summary.statusNote ? h('p', { class: 'pv-status-note' }, plan.summary.statusNote) : null;
      const withheld = plan.summary.cvssCountsNote ? h('p', { class: 'pv-status-note pv-withheld', 'data-testid': 'cvss-counts-withheld' }, plan.summary.cvssCountsNote) : null;
      if (counts.length || note || withheld) place(h('div', { class: 'pv-keep pv-counts-block' }, withheld, ...counts, note));
    } else if (s.kind === 'engagement') {
      heading();
      place(h('table', { class: 'pv-engagement' }, h('tbody', {}, ...s.rows.map((r) => h('tr', {}, h('th', {}, r.label), h('td', {}, ...paragraphs(r.value, r.format, r.literal)))))));
    } else {
      heading();
      for (const p of paragraphs(s.text, s.format, false, 'h2', s.rich)) place(p);
    }
  }

  // ---- findings ----
  const firstOnly = only && plan.findings[0]?.id === only.findingId;
  if (plan.findings.length && !frontOnly && (!only || firstOnly)) place(h('h1', { class: 'pv-chapter', ...(plan.findingsAnchor ? { id: `pv-${plan.findingsAnchor}` } : {}) }, plan.labels.findings), { newPageBefore: true });
  plan.findings.forEach((f, i) => {
    if (frontOnly || (only && f.id !== only.findingId)) return;
    place(h('h1', { class: 'pv-finding', id: `pv-${f.anchor}` }, h('span', { class: 'pv-finding-id' }, `${f.displayId} `), f.title || '(untitled)'), { newPageBefore: i > 0 });
    place(h('table', { class: 'pv-keyfacts' }, h('tbody', {}, ...f.keyFacts.map((k) => h('tr', {}, h('th', {}, k.label),
      h('td', badgeAttrs(k.badge), h('div', {}, k.value), k.detail ? h('div', { class: 'pv-keyfacts-detail' }, k.detail) : null))))));
    if (f.backToSummary) place(backLink());
    for (const s of f.sections) {
      // A short text section (plan keepTogether) moves to the next page as one unit.
      if (s.kind === 'text' && s.keepTogether) { place(h('div', { class: 'pv-keep' }, h('h2', {}, s.label), ...paragraphs(s.text, s.format, s.literal, 'h3', s.rich))); continue; }
      place(h('h2', {}, s.label));
      if (s.kind === 'text') {
        if (s.hasText !== false) for (const p of paragraphs(s.text, s.format, s.literal, 'h3', s.rich)) { p.dataset.section = s.key; place(p); }
        // v10: parts as sub-headings, a formatted sub-heading inside a part one level lower.
        for (const part of s.parts ?? []) {
          place(h('h3', { class: 'pv-part', 'data-part': part.partId }, part.title));
          for (const p of paragraphs(part.text, part.format, false, 'h4', part.rich)) { p.dataset.section = s.key; p.dataset.part = part.partId; place(p); }
        }
        continue;
      }
      if (s.kind === 'references') {
        for (const r of s.rows) place(h('div', { class: 'pv-reference' }, h('p', {}, r.title), r.url ? h('p', { class: 'pv-reference-url' }, r.url) : null));
        continue;
      }
      if (s.kind === 'blocks') {
        // v3 Additional details: text and screenshots in the user's order, one heading.
        for (const blk of s.blocks) {
          if (blk.kind === 'text') for (const p of paragraphs(blk.text, blk.format, false, 'h3', blk.rich)) { p.dataset.block = blk.blockId; place(p); }
          else placeEvidence(blk.image);
        }
        continue;
      }
      for (const ev of s.images) placeEvidence(ev);
    }
  });
  if (!body && !frontOnly) newPage('body');

  function badgeAttrs(badge) {
    return badge ? { class: 'pv-badge', style: `background: #${badge.fill}; color: #${badge.textColor}` } : {};
  }
  function backLink() {
    return h('p', { class: 'pv-back' }, ...internalLink(plan.summary.anchor, plan.labels.backToSummary));
  }
  // A link within the preview, plus a plain-text twin. Firefox writes every link into a
  // printed PDF a second time as a URI holding the page's own address (for the downloaded
  // file, its local path), so its print stylesheet shows the twin instead of the link.
  function internalLink(anchor, text) {
    return [
      h('a', { class: 'pv-link', href: `#pv-${anchor}`, onclick: (e) => { e.preventDefault(); host.querySelector(`#pv-${anchor}`)?.scrollIntoView({ block: 'start' }); } }, text),
      h('span', { class: 'pv-link-text' }, text)
    ];
  }

  function placeEvidence(ev) {
    const im = assets.get(ev.imageId);
    ev.parts.forEach((part) => {
      const scale = part.width / part.sourceWidth;
      // `imagesFor` (the live page): only the shown finding's screenshots are drawn; the
      // others keep their exact box, so pagination and page numbers do not change.
      const drawn = !imagesFor || imagesFor.has(ev.imageId);
      const crop = h('div', { class: 'pv-crop', style: `width: ${px(part.width)}; height: ${px(part.height)}` },
        drawn && h('img', { src: im.dataUrl, alt: `${plan.labels.figure} ${ev.figure}${part.captionSuffix}`, style: `width: ${px(im.width * scale)}; height: ${px(im.height * (part.height / part.sourceHeight))}; top: ${px(-part.y * (part.height / part.sourceHeight))}` }));
      const caption = h('p', { class: 'pv-caption' }, `${plan.labels.figure} ${ev.figure}: ${ev.caption}${part.captionSuffix}`);
      const control = part.index === 1 ? tallControl(ev, part.count) : null;
      place(h('figure', { class: 'pv-figure', dataset: { image: ev.imageId, part: String(part.index) } }, control, crop, caption));
    });
  }

  function tallControl(ev, count) {
    const record = images.get(ev.imageId);
    return h('div', { class: 'pv-control', 'data-ui': '1' },
      h('label', {}, 'Screenshot layout: ',
        h('select', { 'data-testid': 'preview-tall-mode', onchange: (e) => onTallMode(ev.imageId, e.target.value) },
          ...TALL_MODES.map(([v, t]) => h('option', { value: v, selected: record.tallMode === v }, t)))),
      h('span', { class: 'hint' }, count > 1 ? ` ${count} parts` : ' one part'));
  }

  // ---- running footer: logos above; prefix left and Page X of Y right, over a rule ----
  // Numbered as Word numbers them (PAGE of NUMPAGES, since 0.5.4): the cover is page 1.
  const cover = !only && plan.cover.enabled ? 1 : 0;
  bodyPages.forEach(({ footer }, k) => {
    if (plan.running.footerLogos.length) footer.append(logoRow(plan.running.footerLogos));
    footer.append(h('div', { class: 'pv-running pv-running-footer' }, h('span', {}, plan.running.footerPrefix),
      only && only.bodyOffset == null ? h('span', {}) : h('span', {}, `${plan.labels.page} ${k + 1 + cover + (only?.bodyOffset ?? 0)} ${plan.labels.pageOf} ${only ? only.bodyTotal : bodyPages.length + cover}`)));
  });
  return { bodyPages: bodyPages.length, coverPage: plan.cover.enabled };
}
