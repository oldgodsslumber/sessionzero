// Read an expansion's TRAIT, TAG and NARRATIVE POWER entries out of its OCR, using the
// headings listed in tools/expansions.json. Writes <book dir>/labels.json:
//   { traits: {name: {effect, page}}, tags: {...}, narrative: {...} }
//
// usage: node tools/label-entries.mjs <expansion key>      (e.g. xmen)
//
// The entries are prose with the odd bulleted list ("This allows them to:" and four lines).
// book.txt has lost the bullets, so the list is found by indentation in the OCR rows:
// a list item is indented like a paragraph's first line, but so are its wrapped lines,
// and the paragraph after a list is indented on its first line only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVocab, cleanParagraph } from './prose.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const key = process.argv[2];
const X = JSON.parse(fs.readFileSync(path.join(here, 'expansions.json'), 'utf8'))[key];
if (!X) throw new Error('no expansion ' + key + ' in tools/expansions.json');
const dir = path.join(here, '..', X.dir);
const BOOK = fs.readFileSync(path.join(dir, 'book.txt'), 'utf8').split('\n');
const vocab = buildVocab(path.join(dir, 'book.txt'), path.join(dir, 'words.txt'));
const rawFixes = JSON.parse(fs.readFileSync(path.join(here, 'prose-fixes.json'), 'utf8'));
const fixes = { keep: new Set(rawFixes.keep), fixes: rawFixes.fixes };
const squash = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Indentation of a line: its OCR row's x0 against the left edge of its column.
const rowsOf = {};
const indentOf = (pdf, t) => {
  if (!rowsOf[pdf]) rowsOf[pdf] = JSON.parse(fs.readFileSync(path.join(dir, 'ocr', `p${String(pdf).padStart(3, '0')}.json`), 'utf8')).rows;
  const k = squash(t);
  const r = rowsOf[pdf].find(x => squash(x.t) === k) || rowsOf[pdf].find(x => k.startsWith(squash(x.t)) && squash(x.t).length > 8);
  if (!r) return 0;
  const lefts = rowsOf[pdf].filter(x => Math.abs(x.x0 - r.x0) < 60 || Math.abs(x.x0 - r.x0 + 32) < 12).map(x => x.x0).sort((a, b) => a - b);
  // The column's left edge is where most of its lines start.
  const counts = new Map();
  lefts.forEach(x => { const b = Math.round(x / 6); counts.set(b, (counts.get(b) || 0) + 1); });
  const edge = [...counts].sort((a, b) => b[1] - a[1])[0][0] * 6;
  return r.x0 - edge;
};

function section(spec) {
  const [a, b] = spec.pdf.split('-').map(Number);
  const lines = [];
  let pdf = 0, page = 0, on = !spec.after, done = false;
  BOOK.forEach(raw => {
    const m = /^=== PDF (\d+) \/ book (\d+)/.exec(raw);
    if (m) { pdf = +m[1]; page = +m[2]; return; }
    if (pdf < a || pdf > b || done) return;
    const t = raw.trim();
    if (!on) { if (squash(t) === squash(spec.after)) on = true; return; }
    if (spec.until && squash(t) === squash(spec.until)) { done = true; return; }
    if (!t) { lines.push({ blank: true, pdf, page }); return; }
    if (/^\d{1,3}$/.test(t) || /^Art by /i.test(t) || /^\/?\d+\/?\s*[A-Z ]+$/.test(t)) return;
    // Words in the art ("FREE", "HUGS"), unless the line is a heading asked for ("ISO-8").
    if (!/[a-z]/.test(t) && t.length < 12 && !spec.names.some(n => squash(n) === squash(t))) return;
    lines.push({ t, pdf, page });
  });
  return lines;
}

// Entries printed run-in, "Stackable: One of the item's numbered powers...", one paragraph
// each: the Avengers Expansion's iconic item powers and Obvious restrictions. A line drawn
// twice over itself (two of the Obvious restrictions are) is read once.
function inlineEntries(spec) {
  const lines = section(spec).filter((l, i, a) => l.blank || !a[i - 1] || a[i - 1].t !== l.t);
  const out = {};
  let cur = null;
  lines.forEach(l => {
    if (l.blank) return;
    const hit = spec.names.find(n => l.t.startsWith(n + ':'));
    if (hit) { cur = { name: hit, page: l.page, lines: [l.t.slice(hit.length + 1).trim()] }; out[hit] = cur; return; }
    if (cur) cur.lines.push(l.t);
  });
  const missing = spec.names.filter(n => !out[n]);
  if (missing.length) throw new Error('run-in entries not found: ' + missing.join(', '));
  const res = {};
  Object.values(out).forEach(e => { res[e.name] = { effect: cleanParagraph(e.lines, vocab, fixes, []), page: e.page }; });
  return res;
}

function entries(spec) {
  if (spec.inline) return inlineEntries(spec);
  const lines = section(spec), names = new Map(spec.names.map(n => [squash(n), n]));
  const out = {};
  let cur = null;
  lines.forEach(l => {
    if (!l.blank && names.has(squash(l.t.replace(/\.$/, '')))) {
      cur = { name: names.get(squash(l.t.replace(/\.$/, ''))), page: l.page, lines: [] };
      out[cur.name] = cur;
      return;
    }
    if (cur && !l.blank) cur.lines.push({ ...l, ind: indentOf(l.pdf, l.t) > 18 });
  });
  const missing = spec.names.filter(n => !out[n]);
  if (missing.length) throw new Error('headings not found: ' + missing.join(', '));
  const res = {};
  Object.values(out).forEach(e => {
    // Blocks: paragraphs (arrays of lines) and lists (arrays of items, each an array of lines).
    const blocks = [];
    let para = null, list = null;
    const L = e.lines;
    for (let i = 0; i < L.length; i++) {
      const l = L[i], prev = L[i - 1];
      const opensList = prev && /:$/.test(prev.t) && l.ind;
      // Secret Wars draws its bullets as art and sets the items flush ("Examples include:" /
      // "Lycanthropy" / "The Hunger virus"), then indents the paragraph after. Short capitalised
      // lines with no closing stop, after a colon, are that kind of list.
      const flatItem = x => x && !x.ind && x.t.length < 40 && /^[A-Z]/.test(x.t) && !/[.!?]$|:/.test(x.t);
      if (list && list.flat) {
        if (flatItem(l)) { list.items.push([l.t]); continue; }
        blocks.push({ list: list.items });
        list = null;
        para = [l.t];
        blocks.push(para);
        continue;
      }
      if (prev && /:$/.test(prev.t) && flatItem(l) && flatItem(L[i + 1])) {
        list = { flat: true, items: [[l.t]] };
        para = null;
        continue;
      }
      if (list) {
        if (l.ind) {
          const item = list.items[list.items.length - 1];
          if (/^[a-z]/.test(l.t) || !/[.!?:)]$|[a-z]$/.test(item[item.length - 1]) && /^[a-z]/.test(l.t)) item.push(l.t);
          else list.items.push([l.t]);
          continue;
        }
        // An unindented line ends the list. If it carries on the last "item", that item
        // was the first line of the paragraph after the list, not a list item.
        const last = list.items[list.items.length - 1];
        if (/^[a-z]/.test(l.t) || !/[.!?]$/.test(last[last.length - 1])) {
          list.items.pop();
          para = last.slice();
          blocks.push({ list: list.items });
          list = null;
          para.push(l.t);
          blocks.push(para);
          continue;
        }
        blocks.push({ list: list.items });
        list = null;
      }
      if (opensList) {
        list = { items: [[l.t]] };
        para = null;
        continue;
      }
      // A new paragraph: an indented first line after a finished sentence, or a Restriction.
      if (!para || (l.ind && /[.!?)"]$/.test(prev.t)) || /^(Restriction|Example)s?:/.test(l.t)) {
        para = [l.t];
        blocks.push(para);
      } else para.push(l.t);
    }
    if (list) blocks.push({ list: list.items });
    const text = blocks.map(b => Array.isArray(b)
      ? cleanParagraph(b, vocab, fixes, [])
      : b.list.map(it => '• ' + cleanParagraph(it, vocab, fixes, [])).join('\n')).filter(Boolean).join('\n\n');
    res[e.name] = { effect: text, page: e.page };
  });
  return res;
}

const result = {};
// Secret Wars adds narrative limitations (Rank X) and narrative items, both read like a trait.
['traits', 'tags', 'narrative', 'limitations', 'narrativeItems', 'itemPowers', 'itemRestrictions'].forEach(k => { if (X[k]) result[k] = entries(X[k]); });
fs.writeFileSync(path.join(dir, 'labels.json'), JSON.stringify(result, null, 1));
Object.keys(result).forEach(k => console.log(k + ': ' + Object.keys(result[k]).length));
