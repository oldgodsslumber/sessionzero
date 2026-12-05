// tools/build-rules.mjs — generates ../powers.js and ../traits.js: what every power,
// trait and tag DOES.
//
// usage: node tools/build-rules.mjs .book <pack dir>      (writes powers.js and traits.js)
//
// The pack shipped power, trait and tag NAMES and nothing else, which is exactly as much
// as the official sheets give you: you read "Spider-Sense" and then you go and find the
// book. This builds the text that goes beside the name.
//
// WHERE EACH FIELD COMES FROM — PLAN.md §3A, as revised 2026-12-03 (the books win):
//
//   powers  the books' own words. The Bullpen (.book/bullpen-all.json) is the base row:
//           it keeps set, rank and prereqs and fills what no book prints. Then the core
//           and each expansion in publication order lay their printed text on top (layOn),
//           and a later book that rewords a power is the update. A power no book on disk
//           prints keeps the Bullpen's text and says so (source:"expansion?").
//   traits  the book's own Chapter 5 text, because "rules outside the power rows come
//   tags    from the book unless an update is in hand" — and because the book prints
//           three paragraphs on Berserker where the Bullpen prints one line, which is
//           the whole point of putting the text on the sheet.
//
// Nothing here is editorial: every string is the source's, with OCR line wrapping undone.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { buildVocab, cleanParagraph, suspects } from './prose.mjs';

const [bookDir, outDir] = process.argv.slice(2);
if (!bookDir || !outDir) {
  console.error('usage: node tools/build-rules.mjs .book <pack dir>');
  process.exit(2);
}
const read = f => fs.readFileSync(path.join(bookDir, f), 'utf8');
const BP = JSON.parse(read('bullpen-all.json'));
const PARSED = JSON.parse(read('powers-parsed.json'));
const BOOK = read('book.txt').split('\n');

const problems = [];
const squash = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// ─── prose out of OCR ──────────────────────────────────────────────
// The same cleaner the character prose goes through (tools/prose.mjs): it undoes the
// line-end hyphens, puts back the spaces the scan lost between words, and reads the
// book's em dashes as em dashes. Joining the lines by hand instead left "realidentity"
// in Secret Identity and a hyphen wherever the book had a dash.
const vocab = buildVocab(path.join(bookDir, 'book.txt'), path.join(bookDir, 'words.txt'));
const here = path.dirname(fileURLToPath(import.meta.url));
const rawFixes = JSON.parse(fs.readFileSync(path.join(here, 'prose-fixes.json'), 'utf8'));
const fixes = { keep: new Set(rawFixes.keep), fixes: rawFixes.fixes };
const splits = [];
// An entry is one or more paragraphs; "Restriction:" is its own, as the book sets it.
const prose = paras => paras.map(lines => cleanParagraph(lines, vocab, fixes, splits))
  .filter(Boolean).join('\n\n');

// ─── the book's trait and tag entries ────────────────────────────────────────
// Chapter 5 prints both as a name on its own line followed by its paragraphs. The
// only other things in the band are page folios, the PDF markers our OCR added and
// the running head.
// A heading, found by the sentence under it: TRAITS, TAGS and POWERS each appear a
// dozen times in the OCR — in the contents, in the set lists and as a label on all 128
// profiles — so the word alone finds the wrong one.
function headingAt(word, opener) {
  for (let i = 0; i < BOOK.length; i++) {
    if (BOOK[i].trim() !== word) continue;
    const next = BOOK.slice(i + 1, i + 4).map(l => l.trim()).filter(Boolean)[0] || '';
    // Case-blind: the scan read a small-caps lead-in as capitals, the text layer as mixed case.
    if (next.toUpperCase().indexOf(opener.toUpperCase()) === 0) return i;
  }
  return -1;
}
function sectionLines(fromHeading, toHeading) {
  const a = headingAt(fromHeading[0], fromHeading[1]), b = headingAt(toHeading[0], toHeading[1]);
  if (a < 0 || b < 0 || b <= a) throw new Error('cannot find ' + fromHeading[0] + '..' + toHeading[0]);
  const out = [];
  // The heading sits part-way down a printed page, so the page it is on is the last
  // marker BEFORE it. Starting at null left every entry up to the first page break
  // with no page at all.
  let page = null;
  for (let i = a; i >= 0; i--) {
    const m = /^=== PDF (\d+) \/ book (\d+)/.exec(BOOK[i]);
    if (m) { page = +m[2]; break; }
  }
  for (let i = a + 1; i < b; i++) {
    const raw = BOOK[i];
    const m = /^=== PDF (\d+) \/ book (\d+)/.exec(raw);
    if (m) { page = +m[2]; continue; }
    const t = raw.trim();
    if (/^\d{1,3}$/.test(t)) continue;                 // page folio
    // The running head: "TRAITS", "16/BACKSTORIES", "2/COREMECHANICS". It lands in the
    // middle of a paragraph wherever the page turns, and it is the one thing in the band
    // that is set in capitals — "A.I." is the only entry name that is, and it is shorter
    // than any chapter title.
    if (!/[a-z]/.test(t) && (t.indexOf('/') >= 0 || t.replace(/[^A-Z]/g, '').length >= 6)) continue;
    if (/^Art by /.test(t)) continue;
    out.push({ t, page, blank: !t });
  }
  return out;
}

// A heading, as against a line of the paragraph above it: short, starts with a capital,
// ends without sentence punctuation, and is followed by a sentence.
function looksLikeHeading(line, next) {
  const t = line.t;
  if (!t || t.length > 58) return false;
  if (!/^[A-Z(]/.test(t)) return false;
  if (/[.,;:!?]$/.test(t) && !/^[A-Z][a-z]*\.?$/.test(t)) return false;
  if (/^(Restriction|Example|Examples|Tags|Traits|Powers|Prerequisite|Prerequisites)\b/.test(t)) return false;
  // A heading is a label, not a clause: no verbs to speak of and few words.
  if (t.split(/\s+/).length > 7) return false;
  if (!next || !next.t) return false;
  return /^[A-Z"(]/.test(next.t);
}

function parseEntries(fromHeading, toHeading, known) {
  const lines = sectionLines(fromHeading, toHeading);
  const out = {};
  let cur = null, paras = [];
  const lastLine = () => {
    for (let i = paras.length - 1; i >= 0; i--) {
      const p = paras[i];
      if (p.length) return p[p.length - 1];
    }
    return '';
  };
  const add = t => {
    if (!paras.length) paras.push([]);
    paras[paras.length - 1].push(t);
  };
  const flush = () => {
    if (!cur) return;
    const effect = prose(paras.filter(p => p.length));
    if (effect) out[cur.name] = { effect, page: cur.page };
    cur = null; paras = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    // A paragraph break, unless the line before it was plainly mid-sentence: the scan
    // leaves a blank line wherever a page turns, and Tech Reliance turns one mid-clause.
    if (l.blank) {
      if (cur && /[.!?)"]$/.test(lastLine()) && paras.length && paras[paras.length - 1].length) paras.push([]);
      continue;
    }
    const next = lines.slice(i + 1).find(x => !x.blank);
    // A name the source list already knows is a heading whatever it looks like;
    // that is what keeps "A.I." and "X-Gene" from being read as prose.
    const isKnown = known.has(squash(l.t));
    const started = paras.some(p => p.length);
    if (isKnown || (!cur && looksLikeHeading(l, next)) || (cur && started && looksLikeHeading(l, next))) {
      // ...unless the paragraph it would end is plainly mid-sentence.
      const prev = lastLine();
      if (!isKnown && prev && !/[.!?)"]$/.test(prev)) { add(l.t); continue; }
      flush();
      // Straight apostrophe, as the profiles spell it: the text PDF prints "Mahd Wy’ry"
      // and a curly one leaves Black Bolt's tag resolving to nothing.
      cur = { name: l.t.replace(/[‘’]/g, "'"), page: l.page };
      continue;
    }
    if (!cur) continue;
    // The book sets a restriction as its own paragraph, and it reads as one.
    if (/^Restriction:/.test(l.t) && paras.length && paras[paras.length - 1].length) paras.push([]);
    add(l.t);
  }
  flush();
  return out;
}

const bpTraits = new Set(Object.keys(BP.traitsData).map(squash));
const bpTags = new Set(Object.keys(BP.tagsData).map(squash));
// A trait like "Anathema: Lightning/Anti-Venom" is a Bullpen row for one character's
// version of the book's "Anathema", so the base name is what the book prints.
const baseOf = n => String(n).split(':')[0].trim();
[...Object.keys(BP.traitsData)].forEach(n => bpTraits.add(squash(baseOf(n))));
[...Object.keys(BP.tagsData)].forEach(n => bpTags.add(squash(baseOf(n))));

const TRAITS_HEAD = ['TRAITS', 'A trait is a label'];
const TAGS_HEAD = ['TAGS', 'A tag is a label'];
const POWERS_HEAD = ['POWERS', 'POWERS ARE WHAT MAKE'];
const traits = parseEntries(TRAITS_HEAD, TAGS_HEAD, bpTraits);
const tags = parseEntries(TAGS_HEAD, POWERS_HEAD, bpTags);

// ─── the note a name carries ─────────────────────────────────────────────────
// "Connections: Espionage" is the trait Connections with a note. The Bullpen's `map`
// table is where the suggestions for those notes live.
const HINT = {};
Object.keys(BP.map || {}).forEach(k => { HINT[k] = BP.map[k]; });

// ─── powers ──────────────────────────────────────────────────────────────────
// The printed page, from our own scan. Matched on the squashed name as well as the
// exact one: the parser recorded which Bullpen row each entry matched, but a handful
// differ in punctuation or spacing and those rows were being marked as expansions.
const pageOf = {};
PARSED.forEach(e => {
  if (!e.page) return;
  if (e.bullpen) pageOf[e.bullpen] = e.page;
  if (e.name) pageOf['~' + squash(e.name)] = e.page;
});
// A numbered power the Bullpen split from an unnumbered entry — the book prints
// "Mighty", the Bullpen calls it "Mighty 1" — is on the page of the entry it came from.
const powerPage = name => pageOf[name] || pageOf['~' + squash(name)]
  || pageOf['~' + squash(String(name).replace(/\s*\d+$/, ''))] || null;

// Whether the Core Rulebook prints this name at all, for the rows our Chapter 7 parse
// did not reach. Claiming "expansion?" for a power that is plainly in the book — the
// whole Luck set was being marked that way — is worse than admitting we lost the page.
const bookNames = new Set();
BOOK.forEach(l => { const t = l.trim(); if (t && t.length < 50) bookNames.add(squash(t)); });
const inTheBook = name => bookNames.has(squash(name))
  || bookNames.has(squash(String(name).replace(/\s*\d+$/, '')));

const powers = {};
Object.keys(BP.powersData).forEach(name => {
  const b = BP.powersData[name];
  const row = {};
  const set = String(b.set || '').trim();
  if (set) row.set = set;
  ['action', 'duration', 'cost', 'range', 'trigger'].forEach(k => {
    const v = String(b[k] === undefined || b[k] === null ? '' : b[k]).trim();
    if (v && !/^(none|n\/a|-|—)$/i.test(v)) row[k] = v;
  });
  const rank = BP.powerRankReqs ? BP.powerRankReqs[name] : null;
  if (rank && rank > 1) row.rank = rank;
  const pre = (BP.powerPrereqs && BP.powerPrereqs[name]) || [];
  if (pre.length) row.prereqs = pre.slice();
  row.effect = String(b.effect || '').replace(/\s+/g, ' ').trim();
  if (!row.effect) problems.push('power with no effect text: ' + name);
  const pg = powerPage(name);
  if (pg) row.page = pg;
  else if (!inTheBook(name)) row.source = 'expansion?';   // the Bullpen has it; this book does not
  powers[name] = row;
});

// ─── the books' own words ────────────────────────────────────────────────────
// The owner's call, 2026-12-03, reversing 2026-11-06: where a book on disk prints a power,
// ITS text is the rule, not the Bullpen's paraphrase (which drops rules: Time-Out's cost per
// round, most of Cure-All). Books are laid on in publication order — the core here, then
// tools/expansions.json in its order — so where two print the same power the later one
// wins. A reprint in the same words keeps the first book's page; changed words take the
// later book's page and say which book they update. The Bullpen still supplies the set,
// the rank and the prerequisites (structured fields the sheet and the legality report
// use), and anything a book leaves blank. A power no book on disk prints stays the
// Bullpen's, marked source:"expansion?".
const fromBook = {};
// The same words, as far as a scan's OCR can tell: it reads a zero as the letter O.
// And "see page 73" and "see p. 73" are one cross-reference in two house styles.
const wordsOf = s => squash(String(s || '').replace(/\bpage\b/gi, 'p.')).replace(/O/g, '0');
const sameWords = (a, b) => wordsOf(a) === wordsOf(b);
const SHORT = ['action', 'duration', 'cost', 'range'];
const ARTEFACT = /[a-z0-9]\.[A-Z][a-z]|\.\. |[a-z]{3,}- [a-z]|[a-z]{3,}-(?:is|are|was|were|could|would)\b/;
// Before a later book rewords a rule, the earlier expansion's wording goes under alt[book]:
// that book's own characters were written against it (sheet.js mmrRuleVariant). The core's
// is not kept — its characters read the latest — but updatesPage still says where it was.
const ALT_KEYS = ['effect', 'page', 'action', 'duration', 'cost', 'range', 'trigger'];
function keepAlt(row, book) {
  const a = {};
  ALT_KEYS.forEach(k => { if (row[k] !== undefined) a[k] = row[k]; });
  row.alt = Object.assign({}, row.alt || {}, { [book]: a });
}
// A later book can ADD to a power without reprinting it: Secret Wars gives Power Slider one
// more criterion and says the Avengers Expansion "has six criteria to pick from" rather than
// printing them. Replacing the text would lose the six, so its paragraphs from `from` on are
// spliced into the earlier text after the paragraph that starts with `after`
// (tools/expansions.json, `supplements`).
function supplement(old, text, s, name) {
  const paras = old.split('\n\n'), add = text.split('\n\n');
  const at = paras.findIndex(x => x.startsWith(s.after)), from = add.findIndex(x => x.startsWith(s.from));
  if (at < 0 || from < 0) { problems.push('supplement does not fit: ' + name); return text; }
  return [...paras.slice(0, at + 1), ...add.slice(from), ...paras.slice(at + 1)].join('\n\n');
}
// The rank and prerequisites a book prints win too (the rules pass, 2026-12-04). The
// Bullpen's disagreed with the printed Prerequisites line on 180 of the core's powers —
// Sturdy 4 is Rank 6 in the book and 4 in the Bullpen, Mind Reading needs Telepathic Link,
// every Sorcerous spell needs the Sorcerous tag — and the X-Men book's rank-1 Translation
// powers were Rank 2. A prerequisite can be a power, "X or Y", a tag ("Sorcerous") or an
// origin ("Weird Science: Power Cosmic origin"); they are kept as printed and own.js
// mmrLegalityReport tells them apart.
const prereqChanges = [];
function printedPrereqs(row, text, name, key) {
  let rank = 1;
  const pre = [];
  String(text).replace(/\s+/g, ' ').trim().replace(/\.$/, '').split(/,\s*/).forEach(t => {
    if (!t || /^none$/i.test(t)) return;
    const m = /^Rank\s*(\d)$/i.exec(t);
    if (m) rank = +m[1]; else pre.push(t);
  });
  // The core misprints one: Swipe Power needs "Copy Powers", and the power is Copy Power.
  pre.forEach((t, i) => {
    if (!BP.powersData[t] && /s$/.test(t) && BP.powersData[t.slice(0, -1)]) {
      prereqChanges.push(key + ' ' + name + ': the book prints "' + t + '", read as ' + t.slice(0, -1));
      pre[i] = t.slice(0, -1);
    }
  });
  const was = (row.prereqs || []).join(' + ') + ' R' + (row.rank || 1);
  if (rank > 1) row.rank = rank; else delete row.rank;
  if (pre.length) row.prereqs = pre; else delete row.prereqs;
  const now = (row.prereqs || []).join(' + ') + ' R' + (row.rank || 1);
  if (was !== now) prereqChanges.push(key + ' ' + name + ': ' + was + ' -> ' + now);
}
function layOn(parsed, key, supplements) {
  const n = { printed: 0, reprinted: 0, updated: 0 };
  parsed.forEach(e => {
    const row = e.bullpen && powers[e.bullpen];
    if (!row) { problems.push(key + ' power with no Bullpen row: ' + e.name); return; }
    const f = e.fields || {};
    let effect = String(f.effect || '').trim();
    if (f.special) effect += '\n\nSpecial: ' + f.special.trim();
    if (f.restriction) effect += '\n\nRestriction: ' + f.restriction.trim();
    if (!effect) { problems.push(key + ' power entry with no effect: ' + e.name); return; }
    const art = ARTEFACT.exec(effect);
    if (art) problems.push(key + ' power still reads as OCR: ' + e.name + ' -> ' + JSON.stringify(art[0]));
    const prev = fromBook[e.bullpen];
    const sup = supplements && supplements[e.bullpen];
    if (sup && prev) effect = supplement(row.effect, effect, sup, e.bullpen);
    if (prev && sameWords(row.effect, effect)) { n.reprinted++; return; }
    if (prev && prev !== 'core') keepAlt(row, prev);
    SHORT.forEach(k => {
      const v = String(f[k] || '').replace(/\s+/g, ' ').trim().replace(/\.$/, '');
      if (v && !/^(none|n\/a|-|—)$/i.test(v)) row[k] = v;
    });
    if (f.trigger) row.trigger = f.trigger.replace(/\s+/g, ' ').trim();
    if (f.prereq !== undefined) printedPrereqs(row, f.prereq, e.bullpen, key);
    if (prev) { row.updates = prev; row.updatesPage = row.page; n.updated++; } else n.printed++;
    row.effect = effect;
    row.page = e.page;
    if (key === 'core') delete row.book; else row.book = key;
    delete row.source;
    fromBook[e.bullpen] = key;
  });
  return n;
}
const coreText = layOn(PARSED, 'core');

// ─── set names as the profiles print them ────────────────────────────────────
// Chapter 8 prints the set above each power list, and the OCR of those headings has
// its own spellings: MARTIALARTS, SUPER-STRENGTHS, "MAGIC (SORCERY SET)". The sheet
// groups powers by that string, so it needs the printed name of the set.
const SET_FIX = {
  'Martialarts': 'Martial Arts',
  'Omniversal Travels': 'Omniversal Travel',
  'Super-Strengths': 'Super-Strength',
  'Basic': 'Basic Powers',
};

// ─── writing it out ──────────────────────────────────────────────────────────
// One row per line: a 200KB object pretty-printed is unreadable either way, and one
// line per name is greppable and diffs cleanly when a row is corrected.
function emit(name, obj, comment) {
  const keys = Object.keys(obj).sort((a, b) => a.localeCompare(b));
  let s = comment + '\nconst ' + name + ' = {\n';
  s += keys.map(k => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(obj[k]) + ',').join('\n');
  return s + '\n};\n';
}

const counts = { powers: Object.keys(powers).length, traits: Object.keys(traits).length, tags: Object.keys(tags).length };
if (counts.powers < 380) problems.push('only ' + counts.powers + ' powers');
// Counted off the scan: Chapter 5 prints 57 traits and 48 tags. The Bullpen has more
// because it was built with later books; the extras are not in this book and are not
// invented here.
if (counts.traits !== 57) problems.push(counts.traits + ' traits, expected 57');
if (counts.tags !== 48) problems.push(counts.tags + ' tags, expected 48');
// Both lists are printed alphabetically, so a line of prose misread as a heading shows
// up as a name out of order — which is the one parser failure the counts can hide.
[['traits', traits], ['tags', tags]].forEach(([what, table]) => {
  const names = Object.keys(table);
  const sorted = names.slice().sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const bad = names.filter((n, i) => n !== sorted[i]);
  if (bad.length) problems.push(what + ' out of the book\'s alphabetical order: ' + JSON.stringify(bad.slice(0, 6)));
  names.forEach(n => {
    const e = table[n].effect;
    if (e.length < 40) problems.push(what + ' entry too short to be the whole rule: ' + n + ' -> ' + e);
    if (!/^[A-Z"(]/.test(e)) problems.push(what + ' entry starts mid-sentence: ' + n + ' -> ' + e.slice(0, 50));
    if (!table[n].page) problems.push(what + ' entry with no page: ' + n);
    // The OCR artefacts that were found by reading the generated text: a lost space
    // after a digit, a hyphen standing in for an em dash, a doubled full stop. Each one
    // is fixed in tools/prose-fixes.json or in prose.mjs, and this is what stops the
    // next regeneration from quietly putting them back.
    const art = /[a-z0-9]\.[A-Z][a-z]|\.\. |[a-z]{3,}- [a-z]|[a-z]{3,}-(?:is|are|was|were)\b|[a-z]{4,}-\d\b/.exec(e);
    if (art) problems.push(what + ' entry still reads as OCR: ' + n + ' -> ' + JSON.stringify(art[0]));
  });
});

// ─── the expansions ──────────────────────────────────────────────────────────
// tools/expansions.json lists them in publication order; each one on disk adds:
//   powers     its text laid over the Bullpen's by layOn() above, page and `book` with it.
//   narrative  its narrative powers, in its own words.
//   traits,    its own, in its words. One an earlier book also prints is REPLACED, because
//   tags       the later book is the update (the X-Men book rewrites Krakoan for the fall
//              of Krakoa) — unless the words are the same, when the first page stands.
//              `updates` names the earlier book and `updatesPage` its page.
// Every row a book other than the core supplies carries `book`, so the sheet says whose page.
const EXP = JSON.parse(fs.readFileSync(path.join(here, 'expansions.json'), 'utf8'));
const expReport = [`core: ${coreText.printed} powers in its own words`];
const items = {};
const limitations = {};    // Rank X's narrative limitations (Secret Wars)
// One table of rows, each from the latest book that changed it.
function laySame(table, n, e, key, extra) {
  const old = table[n];
  if (old && old.page && sameWords(old.effect, e.effect)) return 'reprinted';
  table[n] = Object.assign({}, extra || {}, { effect: e.effect, page: e.page, book: key });
  if (!old || !old.page) return 'added';
  table[n].updates = old.book || 'core';
  table[n].updatesPage = old.page;
  if (old.alt) table[n].alt = old.alt;
  if (old.book) table[n].alt = Object.assign({}, table[n].alt || {}, { [old.book]: { effect: old.effect, page: old.page } });
  return 'updated';
}
Object.keys(EXP).filter(k => k !== '_').forEach(key => {
  const X = EXP[key], dir = path.join(here, '..', X.dir);
  const pf = path.join(dir, 'powers-parsed.json'), lf = path.join(dir, 'labels.json');
  if (!fs.existsSync(pf) || !fs.existsSync(lf)) { expReport.push(key + ': no parsed entries on disk, skipped'); return; }
  const parsed = JSON.parse(fs.readFileSync(pf, 'utf8')), labels = JSON.parse(fs.readFileSync(lf, 'utf8'));
  const p = layOn(parsed, key, X.supplements);
  const tally = { added: 0, updated: 0, reprinted: 0 };
  const check = (what, n, e) => {
    if (e.effect.length < 40) problems.push(key + ' ' + what + ' too short: ' + n);
    const art = ARTEFACT.exec(e.effect);
    if (art) problems.push(key + ' ' + what + ' still reads as OCR: ' + n + ' -> ' + JSON.stringify(art[0]));
  };
  Object.keys(labels.narrative || {}).forEach(n => {
    const e = labels.narrative[n];
    check('narrative power', n, e);
    if (powers[n] && powers[n].set !== 'Narrative' && !powers[n].source) { problems.push(key + ' narrative power clashes with a power: ' + n); return; }
    if (powers[n] && powers[n].source) delete powers[n];       // the Bullpen's paraphrase of it
    tally[laySame(powers, n, e, key, { set: 'Narrative' })]++;
  });
  const merge = (table, from, what) => Object.keys(from || {}).forEach(n => {
    check(what, n, from[n]);
    tally[laySame(table, n, from[n], key)]++;
  });
  merge(traits, labels.traits, 'trait');
  merge(tags, labels.tags, 'tag');
  // Iconic items (the Avengers Expansion): the item-only powers and the Obvious restrictions.
  // One table, each row saying which it is; the names never meet (no restriction is a power).
  Object.keys(labels.itemPowers || {}).forEach(n => { check('item power', n, labels.itemPowers[n]); tally[laySame(items, n, labels.itemPowers[n], key, { kind: 'power' })]++; });
  Object.keys(labels.itemRestrictions || {}).forEach(n => { tally[laySame(items, n, labels.itemRestrictions[n], key, { kind: 'restriction' })]++; });
  // Secret Wars: narrative items (the Cosmic Cube, the Infinity Gauntlet) join the item table
  // as kind narrative; narrative limitations (Rank X) are a table of their own.
  Object.keys(labels.narrativeItems || {}).forEach(n => { check('narrative item', n, labels.narrativeItems[n]); tally[laySame(items, n, labels.narrativeItems[n], key, { kind: 'narrative' })]++; });
  merge(limitations, labels.limitations, 'narrative limitation');
  expReport.push(`${key}: powers ${p.printed} first printed here, ${p.updated} reworded, ${p.reprinted} reprinted as-is; `
    + `narrative/traits/tags ${tally.added} added, ${tally.updated} reworded, ${tally.reprinted} reprinted as-is`);
});
const left = Object.keys(powers).filter(n => powers[n].source === 'expansion?');
expReport.push(left.length + ' powers still in no book on disk: ' + JSON.stringify(left));

// Every name a character out of the book actually carries has to resolve, or the sheet
// is back to showing a bare label. The resolver in sheet.js is the same shape as this.
const profileRows = file => {
  const s = fs.readFileSync(path.join(outDir, file), 'utf8');
  const open = s.indexOf('MMR_PROFILES.push(') >= 0 ? s.indexOf('(', s.indexOf('MMR_PROFILES.push(')) : s.indexOf('[', s.indexOf('MMR_PROFILES'));
  const close = s.indexOf('MMR_PROFILES.push(') >= 0 ? s.lastIndexOf(')') : s.lastIndexOf(']');
  return JSON.parse('[' + s.slice(open + 1, close).replace(/,(\s*[\]}])/g, '$1').replace(/,\s*$/, '') + ']');
};
const PROFILES = profileRows('profiles.js');
fs.readdirSync(outDir).filter(f => /^profiles-[a-z]+\.js$/.test(f)).forEach(f => PROFILES.push(...profileRows(f)));
// The same peeling as mmrRuleFor() in sheet.js: bracket groups come off one at a time
// (Surprising Power (2) (Grand Illusion, Mirror Images) has two), then a colon comes off
// what is left, then a trailing number. If the two ever disagree this report lies.
function resolvable(name, table) {
  const cands = [];
  const push = k => { const t = String(k || '').trim().replace(/[([]+$/, '').trim(); if (t) cands.push(t); };
  let n = String(name).trim();
  push(n);
  let peeled = n;
  for (let i = 0; i < 4; i++) {
    const m = /^(.*?)\s*[([]\s*([^()[\]]*?)\s*[)\]]?\s*$/.exec(peeled);
    if (!m || !m[1] || m[1] === peeled) break;
    peeled = m[1].trim();
    push(peeled);
  }
  cands.slice().forEach(c => {
    if (c.indexOf(':') <= 0) return;
    let k = c.split(':')[0].trim();
    push(k);
    for (let j = 0; j < 4; j++) {      // "Surprising Power (2): ..." — brackets off what the colon leaves
      const m = /^(.*?)\s*[([]\s*([^()[\]]*?)\s*[)\]]\s*$/.exec(k);
      if (!m || !m[1] || m[1] === k) break;
      k = m[1].trim();
      push(k);
    }
  });
  push(n.replace(/\s*\d+$/, ''));
  const b = /^([^([]+?)\s*[([]/.exec(n);    // before the first bracket, for brackets in a note
  if (b) push(b[1]);
  return cands.some(c => table[c]);
}
const unresolved = { powers: new Set(), traits: new Set(), tags: new Set(), itemPowers: new Set(), itemRestrictions: new Set(), limitations: new Set(), narrativeItems: new Set() };
PROFILES.forEach(p => {
  (p.powers || []).forEach(x => { if (!resolvable(x.name, powers)) unresolved.powers.add(x.name); });
  (p.traits || []).forEach(t => { if (!resolvable(t, traits)) unresolved.traits.add(t); });
  (p.tags || []).forEach(t => { if (!resolvable(t, tags)) unresolved.tags.add(t); });
  // An item's powers are powers or item powers; its restrictions are rows only for the five
  // Obvious ones the book defines (Carried, Worn and the rest are self-explaining examples).
  (p.items || []).forEach(it => {
    it.powers.forEach(n => { if (!resolvable(n, powers) && !resolvable(n, items)) unresolved.itemPowers.add(n); });
    it.restrictions.forEach(n => { if (!resolvable(n, items)) unresolved.itemRestrictions.add(n); });
  });
  (p.limitations || []).forEach(n => { if (!resolvable(n, limitations)) unresolved.limitations.add(n); });
  (p.narrativeItems || []).forEach(n => { if (!resolvable(n, items)) unresolved.narrativeItems.add(n); });
});

const BANNER = `//
// GENERATED by tools/build-rules.mjs. Do not edit: regenerate with
//   node tools/build-rules.mjs .book .
// Corrections to the OCR go in tools/prose-fixes.json, never here.
//
// This is the READING half of PLAN.md M1: what each row does, in the words of the
// source, so the sheet can show a rule beside a name. The structured half — focus as
// a number, actions as flags, inferred rolls, reqTags — is still M1's to add, and it
// belongs beside these rows rather than in place of them.
//
// Every row is in the words of the latest book that prints it (PLAN.md §3A, revised
// 2026-12-03): the Core Rulebook, then each expansion in tools/expansions.json in
// publication order. The Bullpen supplies set, rank and prereqs, and the text only of
// the powers no book on disk prints (source:"expansion?").
//
// A profile carries a name with the character's own particulars attached — "Animal
// Communication (Bugs)", "Connections: Military (Dora Milaje)" — so the lookup is
// mmrRuleFor() in sheet.js, never a bare index.
`;

// The PDF draws some lines twice, or runs an art credit into a paragraph, in ways the
// de-duplication does not catch. Each is corrected by name in prose-fixes.json "powerFixes"
// ([power, printed, corrected]) and must still be there to correct: a fix that no longer
// matches means the extraction changed, and is an error rather than a silent no-op.
(rawFixes.powerFixes || []).forEach(([name, from, to]) => {
  const row = powers[name];
  if (!row || String(row.effect).split(from).length !== 2) throw new Error('powerFixes: nothing to correct in ' + name);
  row.effect = row.effect.split(from).join(to);
});

const powersFile = `// systems/marvel-multiverse/powers.js - what a power DOES. ${Object.keys(powers).length} of them.
${BANNER}`
  + emit('MMR_POWER_RULES', powers,
    '\n// set, action, duration, cost, range, trigger, rank, prereqs, effect, page.\n'
    + '// source:"expansion?" means the Bullpen has it and no book on disk prints it.\n'
    + '// book is the expansion whose page this is (tools/expansions.json); no book means the Core Rulebook.')
  + emit('MMR_ITEM_RULES', items,
    '\n// What an iconic item\'s own powers and Obvious restrictions do (Avengers Expansion,\n'
    + '// "Iconic Items"). kind is power or restriction. An item\'s other powers are in MMR_POWER_RULES.\n'
    + '// kind narrative is a narrative item (Secret Wars): a Rank X character\'s, or a plot\'s.')
  + emit('MMR_LIMITATION_RULES', limitations,
    '\n// Narrative limitations (Secret Wars, "Narrative Limitations"): what holds a Rank X character back.')
  + '\n// The printed set headings in Chapter 8, as the OCR read them, mapped to the real\n'
  + '// name. mmrSetLabel() is what applies them.\n'
  + 'const MMR_SET_FIX = ' + JSON.stringify(SET_FIX, null, 2) + ';\n';

const traitsFile = `// systems/marvel-multiverse/traits.js - what a trait or tag DOES.
// ${counts.traits} traits and ${counts.tags} tags from the Core Rulebook, plus each expansion's in tools/expansions.json
// (a row with "book" is the expansion's). The Bullpen knows more of both; the rest come from
// books not on disk and are not invented here.
${BANNER}`
  + emit('MMR_TRAIT_RULES', traits, '')
  + emit('MMR_TAG_RULES', tags, '')
  + emit('MMR_NOTE_HINTS', HINT,
    '\n// What the particulars on a trait or tag tend to be, for the ones that take them.');

// Every printed prerequisite has to name something: a power, "X or Y" of powers, a tag,
// a trait, or an origin.
Object.keys(powers).forEach(n => (powers[n].prereqs || []).forEach(q => {
  const ok = q.split(/\s+or\s+/).every(x => powers[x] || tags[x] || traits[x] || /\borigin$/i.test(x));
  if (!ok) problems.push('prerequisite names nothing: ' + n + ' -> ' + q);
}));
if (problems.length) {
  console.error('REFUSING TO WRITE:');
  problems.forEach(p => console.error('  - ' + p));
  if (process.env.MMR_DEBUG) {
    console.error('traits: ' + JSON.stringify(Object.keys(traits)));
    console.error('tags: ' + JSON.stringify(Object.keys(tags)));
    const miss = (bp, got) => Object.keys(bp).filter(n => !got[n] && !got[baseOf(n)]);
    console.error('bullpen traits not found: ' + JSON.stringify(miss(BP.traitsData, traits)));
    console.error('bullpen tags not found: ' + JSON.stringify(miss(BP.tagsData, tags)));
  }
  process.exit(1);
}
fs.writeFileSync(path.join(outDir, 'powers.js'), powersFile, 'utf8');
fs.writeFileSync(path.join(outDir, 'traits.js'), traitsFile, 'utf8');
console.log('wrote powers.js and traits.js: ' + JSON.stringify({ powers: Object.keys(powers).length, traits: Object.keys(traits).length, tags: Object.keys(tags).length }));
expReport.forEach(r => console.log('  ' + r));
fs.writeFileSync(path.join(bookDir, 'prereq-changes.txt'), prereqChanges.join('\n') + '\n', 'utf8');
console.log('  ' + prereqChanges.length + ' powers take their rank or prerequisites from a book, not the Bullpen (' + bookDir + '/prereq-changes.txt)');
['powers', 'traits', 'tags', 'itemPowers', 'itemRestrictions', 'limitations', 'narrativeItems'].forEach(k => {
  const u = [...unresolved[k]];
  if (u.length) console.log('  ' + u.length + ' ' + k + ' on a profile that resolve to nothing: ' + JSON.stringify(u.slice(0, 12)));
  else console.log('  every ' + k + ' name on all ' + PROFILES.length + ' profiles resolves');
});
