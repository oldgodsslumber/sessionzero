// Read the POWER ENTRIES out of an expansion's OCR (book.txt from order.js) and compare each
// with the Bullpen row of the same name. An entry is the book's usual shape:
//
//   Evil Eye                                         <- name
//   The character can inflict trouble on ...         <- flavour line (italic in print)
//   Power Set: Luck                                  <- fields, any order, Effect last
//   Prerequisites: Jinx You, Rank 2
//   ...
//   Effect: The character picks a foe ...            <- runs on until the next name
//
// usage: node tools/power-entries.mjs <book dir> <firstPdf>-<lastPdf> [<firstPdf>-<lastPdf> ...]
// writes <book dir>/powers-parsed.json and prints the comparison.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVocab, cleanParagraph } from './prose.mjs';

const [, , bookDir, ...ranges] = process.argv;
const here = path.dirname(fileURLToPath(import.meta.url));
const BOOK = fs.readFileSync(path.join(bookDir, 'book.txt'), 'utf8').split('\n');
const BP = JSON.parse(fs.readFileSync(path.join(bookDir, 'bullpen-all.json'), 'utf8'));
const squash = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const bpKey = new Map(Object.keys(BP.powersData).map(n => [squash(n), n]));
const vocab = buildVocab(path.join(bookDir, 'book.txt'), path.join(bookDir, 'words.txt'));
const rawFixes = JSON.parse(fs.readFileSync(path.join(here, 'prose-fixes.json'), 'utf8'));
const fixes = { keep: new Set(rawFixes.keep), fixes: rawFixes.fixes };

const want = ranges.map(r => r.split('-').map(Number));
const inRange = pdf => want.some(([a, b]) => pdf >= a && pdf <= b);

// The pages asked for, as lines, with page furniture dropped.
const lines = [];
let pdf = 0, page = 0;
BOOK.forEach(raw => {
  const m = /^=== PDF (\d+) \/ book (\d+)/.exec(raw);
  if (m) { pdf = +m[1]; page = +m[2]; lines.push({ t: '', page, blank: true }); return; }
  if (!inRange(pdf)) return;
  const t = raw.trim();
  if (!t) { lines.push({ t: '', page, blank: true }); return; }
  if (/^\d{1,3}$/.test(t) || /^Art by /i.test(t) || /^\/?\d+\/?\s*[A-Z ]+$/.test(t)) return;   // folio, credit, running head
  lines.push({ t, page });
});

// The OCR drops a colon now and then ("Effect The character picks..."), so a label with no
// colon still counts when a sentence opener follows it.
const FIELD = /^(Power Sets?|Prerequisites?|Action|Trigger|Duration|Range|Cost|Effect|Special|Restrictions?)(?:\s*:\s*|\s+(?=(?:The|When|With|If|A|An|This)\s))(.*)$/;
const fieldKey = k => ({ 'power set': 'set', 'power sets': 'set', prerequisite: 'prereq', prerequisites: 'prereq',
  restriction: 'restriction', restrictions: 'restriction' })[k.toLowerCase()] || k.toLowerCase();

// A text PDF (tools/pdftext.py) keeps each line's font, and an entry name is set in
// AuthenticSans at about 13pt: on those books that, not the shape of the line, says what a
// name is. A scan's OCR has no fonts, so HEADS stays empty and the heuristics below decide.
const HEADS = new Set();
for (let n = 1; n <= 999; n++) {
  if (!inRange(n)) continue;
  const f = path.join(bookDir, 'ocr', 'p' + String(n).padStart(3, '0') + '.json');
  if (!fs.existsSync(f)) continue;
  JSON.parse(fs.readFileSync(f, 'utf8')).rows.forEach(r => {
    if (/AuthenticSans/.test(r.font || '') && r.size >= 11.5 && r.size <= 14.5) HEADS.add(r.t.trim());
  });
}
// The exact line, not its squashed form: a sentence ending "...works the same as" / "Postcognition 1."
// squashes to a power's name.
const isHead = t => HEADS.has(String(t || '').trim());

// An entry is anchored at its "Power Set:" line; its name is the last short title-ish line
// above, over at most one flavour sentence. With fonts, only a capital "Power Set:" counts:
// prose says "the Teleportation power set: Telespot" too.
const anchors = [];
lines.forEach((l, i) => { if ((HEADS.size ? /^Power Sets?\s*:/ : /^Power Sets?\s*:/i).test(l.t)) anchors.push(i); });
// The OCR adds a stray full stop to a name now and then ("Soothing Touch."), or doubles a
// letter ("Understand Spoken Languagee"); a name one edit from a Bullpen name is that name.
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function bpName(t) {
  const k = squash(t);
  if (bpKey.has(k)) return bpKey.get(k);
  if (k.length < 8) return null;
  const near = [...bpKey.keys()].filter(x => Math.abs(x.length - k.length) <= 1 && lev(x, k) <= 1);
  return near.length === 1 ? bpKey.get(near[0]) : null;
}
const isTitle = t => t && t.length < 40 && /^[A-Z0-9]/.test(t) && (!/[.,:;]$/.test(t) || !!bpName(t.slice(0, -1))) && !FIELD.test(t)
  && t.split(/\s+/).every(w => /^[A-Z0-9(&'-]/.test(w) || /^(of|the|and|a|an|to|in|on|or|for|with)$/.test(w));
const entries = anchors.map(a => {
  let h = a - 1;
  const flav = [];
  if (HEADS.size) {
    while (h >= 0 && a - h <= 12 && !isHead(lines[h].t)) { if (!lines[h].blank) flav.unshift(lines[h].t); h--; }
    return isHead((lines[h] || {}).t) ? { a, h, flav } : null;
  }
  while (h >= 0 && a - h <= 6) {
    const t = lines[h].t;
    if (lines[h].blank) { h--; continue; }
    if (isTitle(t) && (bpName(t) || flav.length)) break;
    if (isTitle(t) && !/[.!?]$/.test(t)) break;
    flav.unshift(t); h--;
  }
  return { a, h, flav };
}).filter(Boolean);

const out = [];
entries.forEach((e, idx) => {
  const stop = idx + 1 < entries.length ? entries[idx + 1].h : lines.length;
  const rec = { name: lines[e.h] ? lines[e.h].t : '?', page: lines[e.a].page, flavour: e.flav.join(' '), fields: {} };
  let cur = null, paras = null;
  for (let i = e.a; i < stop; i++) {
    const l = lines[i];
    if (l.blank) continue;
    if (i > e.a && isHead(l.t)) break;          // the next name, or a set's introduction
    const m = FIELD.exec(l.t);
    if (m) {
      cur = fieldKey(m[1]);
      paras = rec.fields[cur] = rec.fields[cur] || [[]];
      if (m[2]) paras[paras.length - 1].push(m[2]);
      continue;
    }
    if (!cur) continue;
    // A section heading in capitals ("NARRATIVE POWERS") ends the last entry of a list.
    if (/^[A-Z][A-Z ]{6,}$/.test(l.t) && l.t.split(' ').length >= 2) break;
    // A new paragraph in the effect: the line before ended a sentence and this one is indented
    // in print, which the OCR shows only as the sentence ending. Good enough for long effects.
    const last = paras[paras.length - 1];
    if (cur === 'effect' && last.length && /[.!?)]$/.test(last[last.length - 1]) && /^[A-Z]/.test(l.t)
      && last.join(' ').length > 120) paras.push([]);
    paras[paras.length - 1].push(l.t);
  }
  Object.keys(rec.fields).forEach(k => {
    rec.fields[k] = rec.fields[k].filter(p => p.length).map(p => cleanParagraph(p, vocab, fixes, [])).join('\n\n');
  });
  rec.name = rec.name.replace(/[‘’]/g, "'").replace(/\.$/, '');
  rec.bullpen = bpName(rec.name);
  if (rec.bullpen) rec.name = rec.bullpen;      // the OCR's spelling is not the book's
  out.push(rec);
});

// ─── the comparison ──────────────────────────────────────────────────────────
const words = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
function dice(a, b) {
  const grams = w => { const m = new Map(); for (let i = 0; i < w.length - 1; i++) { const k = w[i] + ' ' + w[i + 1]; m.set(k, (m.get(k) || 0) + 1); } return m; };
  const A = grams(words(a)), B = grams(words(b));
  let hit = 0, na = 0, nb = 0;
  A.forEach(v => { na += v; }); B.forEach(v => { nb += v; });
  A.forEach((v, k) => { hit += Math.min(v, B.get(k) || 0); });
  return na + nb ? 2 * hit / (na + nb) : 1;
}
out.forEach(r => {
  if (!r.bullpen) return;
  const b = BP.powersData[r.bullpen];
  r.sim = +dice(r.fields.effect, b.effect).toFixed(2);
  r.diff = [];
  const n = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').replace(/\.$/, '').trim();
  if (r.fields.set && n(r.fields.set) !== n(b.set)) r.diff.push(`set "${r.fields.set}" vs "${b.set}"`);
  ['action', 'duration', 'cost', 'range', 'trigger'].forEach(k => {
    if (r.fields[k] && b[k] && n(r.fields[k]) !== n(b[k])) r.diff.push(`${k} "${r.fields[k]}" vs "${b[k]}"`);
  });
});
fs.writeFileSync(path.join(bookDir, 'powers-parsed.json'), JSON.stringify(out, null, 1));
const missing = out.filter(r => !r.bullpen);
console.log(out.length, 'entries;', out.length - missing.length, 'in the Bullpen;', missing.length, 'not');
missing.forEach(r => console.log('  NOT IN BULLPEN p' + r.page + ' ' + r.name + ' [' + r.fields.set + ']'));
out.filter(r => r.bullpen && (r.sim < 0.8 || r.diff.length)).forEach(r =>
  console.log(`  p${r.page} ${r.name}: sim ${r.sim}${r.diff.length ? '; ' + r.diff.join('; ') : ''}`));
