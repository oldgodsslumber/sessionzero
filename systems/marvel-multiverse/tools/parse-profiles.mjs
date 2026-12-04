// One-shot: turn the OCR of Chapter 8 into structured profiles, and say what it doubts.
// Not a build step. It writes .book/profiles.json; the app never runs it.
//
// usage: node tools/parse-profiles.mjs <.book dir> [overrides.json]
//
// Numbers come from boxes.json (each stat box cropped and read alone). Text comes from
// the whole-page OCR, read by position. checkProfile() then re-derives what the rules say
// each number should be, so a misread shows up as a contradiction rather than a stat.
import fs from 'node:fs';
import path from 'node:path';

const [, , bookDir, overridesFile] = process.argv;
const boxes = JSON.parse(fs.readFileSync(path.join(bookDir, 'boxes.json'), 'utf8'));
const bullpen = JSON.parse(fs.readFileSync(path.join(bookDir, 'bullpen-all.json'), 'utf8'));
const overrides = overridesFile && fs.existsSync(overridesFile)
  ? JSON.parse(fs.readFileSync(overridesFile, 'utf8')) : {};

const squash = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const ABIL = ['melee', 'agility', 'resilience', 'vigilance', 'ego', 'logic'];

// ── names the labels may resolve to ──────────────────────────────────────────
// Narrative powers (the X-Men book's Restart, Duplicate Self...) sit in their own Bullpen
// table; a profile lists them under a NARRATIVE heading like any other power. An expansion's
// own labels.json (tools/label-entries.mjs) adds the traits and tags it defines.
const LABELS_FILE = path.join(bookDir, 'labels.json');
const BOOK_LABELS = fs.existsSync(LABELS_FILE) ? JSON.parse(fs.readFileSync(LABELS_FILE, 'utf8')) : {};
// Only the book's OWN narrative powers: the Bullpen's whole table includes "Multiversal", which
// swallowed the core's "Omniversal Travel (Multiversal)" heading as a power.
const POWER_NAMES = [...Object.keys(bullpen.powersData), ...Object.keys(BOOK_LABELS.narrative || {})];
const TRAIT_NAMES = [...Object.keys(bullpen.traitsData), ...Object.keys(BOOK_LABELS.traits || {})];
const TAG_NAMES = [...Object.keys(bullpen.tagsData), ...Object.keys(BOOK_LABELS.tags || {})];
// Elemental Control's elements, plus the two the X-Men book adds (p. 154).
const ELEMENTS = new Set(Object.keys(bullpen.ELEMENT_TYPES || {}).concat(['Chemical', 'Toxin', 'Energy', 'Fire', 'Ice', 'Air', 'Earth', 'Water', 'Sound', 'Electricity', 'Force', 'Hellfire', 'Light', 'Darkness']).map(squash));
// The power-set names, for headings the OCR read in mixed case ("POwer COnTrOL").
const SET_KEYS = new Set(Object.values(bullpen.powersData).flatMap(p => String(p.set || '').split(',')).map(squash)
  .concat(['NARRATIVE', 'NARRATIVEPOWER', 'NARRATIVEPOWERS']));
const POWER_KEYS = new Map(POWER_NAMES.map(n => [squash(n), n]));
const LABEL_KEYS = new Map([...TRAIT_NAMES, ...TAG_NAMES].map(n => [squash(n), n]));

// Names the book prints differently from the catalogue. Each was read off the scan.
const POWER_ALIAS = {
  'Mist of Morpheus': 'Mists of Morpheus', 'Additional Limb': 'Additional Limbs',
  'Spin and Throw': 'Spin & Throw', 'Energy Blast': 'Elemental Blast', 'Energy Burst': 'Elemental Burst',
  // The book prints these without a number, so the first in the sequence is the reading.
  'Heightened Senses': 'Heightened Senses 1', 'Elemental Protection': 'Elemental Protection 1',
};
const LABEL_ALIAS = { 'Font of Knowledge': 'Font of Information', 'Tech-Reliance': 'Tech Reliance',
  // The X-Men book's spellings of Bullpen rows.
  'Dependent': 'Dependents', 'Signature Weapons': 'Signature Weapon' };
// Printed on a profile and absent from the Bullpen's lists; kept as printed.
const PRINTED_LABELS = ['Prescription Pad'];
const CANON_POWER = new Map(POWER_NAMES.map(n => [squash(n), n]));
const CANON_LABEL = new Map([...TRAIT_NAMES, ...TAG_NAMES, ...PRINTED_LABELS].map(n => [squash(n), n]));
Object.keys(POWER_ALIAS).forEach(k => CANON_POWER.set(squash(k), POWER_ALIAS[k]));
Object.keys(LABEL_ALIAS).forEach(k => CANON_LABEL.set(squash(k), LABEL_ALIAS[k]));

function repair(t) {
  return String(t)
    // The scan's OCR dropped the opening bracket; the text PDF keeps it, so only add a missing one.
    .replace(/^(.*?)\s*\(?\s*(\d+ points to shatter)\)?$/, '$1 ($2)')
    // The X-Men scan glues a tier to its name ("Protection2", "Sturdy2") and loses the
    // opening bracket of a note ("Extended Reach 1Tongue Only)", "Flight 1 except for Queens)").
    .replace(/([a-z])(\d)\b/g, '$1 $2')
    .replace(/^(.*?\s\d)\s*([A-Za-z][^()]*\))$/, '$1 ($2')
    .replace(/^(Surprising Power)\s*(\d)\b/, '$1 ($2)')
    // ...but a bracket that carries on ("Big (Reach 2; Kid Juggernaut form only)") is left open.
    .replace(/\bBig\s*\(?\s*Reach\s*(\d)\)?(?!\s*;)/, 'Big (Reach $1)')
    .replace(/^Grow 1\s*permanently Huge size;\s*Reach 5\)$/, 'Grow 1 (permanently Huge size; Reach 5)')
    .replace(/^[.\s]+/, '').replace(/\s+/g, ' ').trim();
}
function resolveOne(t, canon) {
  const m = /^(.*?)\s*([:(\[].*)?$/.exec(t);
  const name = canon.get(squash(t)) || canon.get(squash(m[1]));
  if (!name) return null;
  const note = canon.get(squash(t)) ? '' : String(m[2] || '').replace(/^:\s*/, '').trim();
  return { name, note };
}
// One OCR line can hold two entries when the columns sat close together, so try each split.
// Memoised: an unreadable line of twenty words is 2^19 splits without it (the X-Men book's
// long OCR'd labels hung the parse), and a few hundred with it.
const _resolved = new WeakMap();
function resolveAll(text, canon) {
  if (!_resolved.has(canon)) _resolved.set(canon, new Map());
  const memo = _resolved.get(canon), t = repair(text);
  if (memo.has(t)) return memo.get(t);
  let res = null;
  const one = resolveOne(t, canon);
  if (one) res = [one];
  else {
    const words = t.split(' ');
    for (let i = 1; i < words.length && !res; i++) {
      const a = resolveAll(words.slice(0, i).join(' '), canon);
      const b = a && resolveAll(words.slice(i).join(' '), canon);
      if (a && b) res = [...a, ...b];
    }
  }
  memo.set(t, res);
  return res;
}
function resolveList(list, canon, fix) {
  const out = [], bad = [];
  list.forEach(x => {
    const r = resolveAll(fix && fix[x] ? fix[x] : x, canon);
    if (r) out.push(...r); else bad.push(x);
  });
  return { out, bad };
}

// ── reading the numeric boxes ────────────────────────────────────────────────
function num(cell) {
  const t = String(cell && cell[0] || '').replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/S/g, '5');
  const m = /[-+–]?\d+/.exec(t);
  return m ? parseInt(m[0].replace('–', '-'), 10) : null;
}
const dash = cell => /^[-–—_.\s]*$/.test(String(cell && cell[0] || ''));

// ── reading the text by position ─────────────────────────────────────────────
function loadRows(pdf) {
  const f = path.join(bookDir, 'ocr', `p${String(pdf).padStart(3, '0')}.json`);
  return JSON.parse(fs.readFileSync(f, 'utf8')).rows;
}

// An item box: a title in 10pt slab bold, then "Powers:", "Restrictions:" and "Power Value:"
// in 8pt bold, each list's entries one per bullet. A bullet's line starts at the box's
// column edge and its wrapped lines are indented; an entry with its own label ("Weapon:",
// "Effect Options:", "Requires:") opens in black. A wide box (Iron Man's armor) has two
// columns and is read down the first, then the second. Power Value can run on for lines
// ("22 (2 for Thor, since he already has most of the powers granted)").
function itemBoxes(pdf, rows) {
  const f = path.join(bookDir, 'ocr', `p${String(pdf).padStart(3, '0')}.json`);
  const boxes = JSON.parse(fs.readFileSync(f, 'utf8')).boxes || [];
  return boxes.map((b, i) => {
    const mine = rows.filter(r => r.box === i).sort((a, c) => a.y0 - c.y0 || a.x0 - c.x0);
    const isTitle = r => /Bold$/.test(r.font) && r.size >= 9.5;
    const title = mine.filter(isTitle).map(r => r.t.trim()).join(' ').replace(/\s+/g, ' ');
    // Secret Wars runs a line across the foot of some boxes: "Note: Mar-Vell has Mighty 2, so
    // for him, the Power Value is 20." or "Wearer also gains this tag: A.I. (Xandarian
    // Worldmind)". Everything from there down is the foot, read apart from the columns.
    const FOOT = /^(Note|Wearer also gains th(?:is|ese) tags?)\s*:\s*(.*)$/i;
    const footY = Math.min(...mine.filter(r => !isTitle(r) && FOOT.test(r.t.trim())).map(r => r.y0));
    const foot = mine.filter(r => !isTitle(r) && r.y0 >= footY);
    const body = mine.filter(r => !isTitle(r) && r.y0 < footY);
    const starts = [...new Set(body.map(r => Math.round(r.x0)))].sort((a, c) => a - c);
    const cols = [];
    starts.forEach(x => { if (!cols.length || x - cols[cols.length - 1] > 120) cols.push(x); });
    const colOf = r => { let c = 0; cols.forEach((x, k) => { if (r.x0 >= x - 10) c = k; }); return c; };
    const lines = cols.flatMap((x, k) => body.filter(r => colOf(r) === k).map(r => ({ r, indent: r.x0 - x > 8 })));
    const item = { x0: b.x0, kind: b.label, name: title, powers: [], restrictions: [], value: '' };
    let list = null;
    lines.forEach(({ r, indent }) => {
      const t = r.t.trim();
      const head = /^(Origin|Powers|Restrictions|Traits|Tags)\s*:\s*(.*)$/.exec(t);
      if (/Bold$/.test(r.font) && head) {
        if (head[1] === 'Origin') { item.origin = head[2]; list = 'origin'; return; }
        list = head[1].toLowerCase();
        if (!item[list]) item[list] = [];   // Traits and Tags only where printed (Kid Juggernaut's gem)
        if (head[2]) item[list].push(head[2]);
        return;
      }
      const pv = /^Power Value\s*:\s*(.*)$/.exec(t);
      if (/Bold$/.test(r.font) && pv) { item.value = pv[1]; list = 'value'; return; }
      if (list === 'value') { item.value += ' ' + t; return; }
      if (list === 'origin') { item.origin += ' ' + t; return; }
      if (!list) { item.unread = (item.unread || []).concat(t); return; }
      const arr = item[list];
      if (indent && arr.length) arr[arr.length - 1] += (/-$/.test(arr[arr.length - 1]) ? '' : ' ') + t;
      else arr.push(t);
    });
    // Two slips in print. American Dream's shield sets "Multiplierbonus" with no space, and
    // Mjolnir's "Damage" runs past the edge of its box and is clipped to "Dama" (PDF p. 169).
    const fix = t => t.replace(/Multiplierbonus/g, 'Multiplier bonus').replace(/\bDama Multiplier/g, 'Damage Multiplier');
    item.powers = item.powers.map(fix);
    let fk = null;
    foot.sort((a, c) => a.y0 - c.y0 || a.x0 - c.x0).forEach(r => {
      const m = FOOT.exec(r.t.trim());
      if (m) {
        fk = /^Note$/i.test(m[1]) ? 'note' : 'tags';
        if (fk === 'note') item.note = (item.note ? item.note + ' ' : '') + m[2];
        else item.tags = (item.tags || []).concat(m[2]);
        return;
      }
      if (fk === 'note') item.note += ' ' + r.t.trim();
      else if (fk === 'tags') item.tags[item.tags.length - 1] += ' ' + r.t.trim();
    });
    if (item.note) item.note = item.note.replace(/\s+/g, ' ').trim();
    return item;
  }).sort((a, c) => a.x0 - c.x0).map(({ x0, ...it }) => it);   // left to right, as printed
}

const find = (rows, word) => rows.find(r => r.t.replace(/\s/g, '').toUpperCase() === word && r.t === r.t.toUpperCase());

// The biography column is to the right of the stats, above the Powers rule; Traits & Tags
// sit between. Column heads are upper case; entries hang under them.
const isHead = t => {
  const letters = t.replace(/[^A-Za-z]/g, '');
  const upper = letters.replace(/[^A-Z]/g, '');
  // A set's own name is a heading however the OCR cased it; no power shares a set's name.
  if (SET_KEYS.has(squash(t.replace(/\(.*$/, '')))) return true;
  return /^[A-Za-z(]/.test(t) && letters.length > 2 && upper.length / letters.length >= 0.7;
};

function joinWraps(lines, known) {
  // Labels wrap. Read forward, deciding at each line whether the next one continues this
  // label or starts another. A fragment like "Scientific" cannot stand alone, so it is not
  // enough to ask whether a line is a known name: ask whether it STARTS one.
  const L = lines.map(r => ({ ...r, t: r.t.replace(/^[+*•◆.\s]+/, '') })).filter(r => r.t);
  const glue = (x, y) => (x.endsWith('-') ? x + y : x + ' ' + y);
  const startsKnown = i => {
    let t = '';
    for (let k = i; k < Math.min(L.length, i + 4); k++) {
      t = t ? glue(t, L[k].t) : L[k].t;
      if (known(t)) return true;
    }
    return false;
  };
  const out = [];
  let i = 0;
  while (i < L.length) {
    let t = L[i].t, j = i + 1;
    while (j < L.length) {
      const next = L[j].t;
      const openParen = (t.match(/\(/g) || []).length > (t.match(/\)/g) || []).length;
      const forced = openParen || /[:\-,]$/.test(t) || /^[a-z(]/.test(next) || (/\)$/.test(next) && !/\(/.test(next));
      // A label that is already whole only continues when the next line cannot begin one.
      if (forced || !startsKnown(j)) { t = glue(t, next); j++; continue; }
      break;
    }
    out.push(t);
    i = j;
  }
  return out.map(t => t.replace(/\s+/g, ' ').replace(/\s*:\s*/g, ': ').trim());
}

function columnLines(rows) {
  // Sort a region into lines per column, grouped by x start.
  return rows.slice().sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

// History and Personality: the prose in the biography column, in paragraphs. A section
// ends at the next heading, so Emma Frost's Alternate Form does not read as her personality.
function isSectionHead(t) {
  const letters = t.replace(/[^A-Za-z]/g, ''), upper = letters.replace(/[^A-Z]/g, '');
  return letters.length > 3 && letters.length < 24 && upper.length / letters.length >= 0.7 && !/[.,]$/.test(t.trim());
}
function bioSections(rows, bioX, bottom) {
  const col = rows.filter(r => r.x0 >= bioX && r.y0 < bottom).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const lines = [];
  col.forEach(r => {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y0 - r.y0) < 9) { last.t += ' ' + r.t.trim(); last.y1 = Math.max(last.y1, r.y1); }
    else lines.push({ y0: r.y0, y1: r.y1, x0: r.x0, t: r.t.trim() });
  });
  // The page's own line spacing, from the middle of each line: the tops jitter by a few pixels.
  const mid = l => (l.y0 + l.y1) / 2;
  const gaps = lines.slice(1).map((l, i) => mid(l) - mid(lines[i])).filter(g => g > 10 && g < 60).sort((a, b) => a - b);
  const pitch = gaps[gaps.length >> 1] || 22;
  const out = { history: [], personality: [], altForm: [], behavior: [] };
  let cur = null, prev = null, paras = null;
  lines.forEach(l => {
    const k = squash(l.t);
    if (k === 'HISTORY') { cur = 'history'; paras = out.history; prev = null; return; }
    // Secret Wars heads the same section "Playing As" (how the character thinks and fights).
    if (k === 'PERSONALITY' || k === 'PLAYINGAS') { cur = 'personality'; paras = out.personality; prev = null; return; }
    // The rules for a second form ("Numbers after a slash are for her Penance form") are the
    // reading key to the stat block, so they become the profile's form note.
    if (k === 'ALTERNATEFORM' || k === 'ALTERNATEFORMS') { cur = 'altForm'; paras = out.altForm; prev = null; return; }
    // A Rank X profile (Secret Wars) has no stat block; it says how the being behaves instead.
    if (k === 'STANDARDBEHAVIOR') { cur = 'behavior'; paras = out.behavior; prev = null; return; }
    if (isSectionHead(l.t)) { cur = null; return; }
    if (!cur) return;
    // A paragraph break leaves a visible gap, and only ever follows the end of a sentence.
    const ended = prev && /[.!?"”)]$/.test(prev.t);
    if (!paras.length || (ended && mid(l) - mid(prev) > pitch * 1.25)) paras.push([l.t]);
    else paras[paras.length - 1].push(l.t);
    prev = l;
  });
  return out;
}

function parseText(pdf, box) {
  const rows = loadRows(pdf);
  const dx = box.dx || 0;
  const res = { name: '', bio: {}, speeds: {}, traits: [], tags: [], powers: [] };

  const titleRow = rows.filter(r => r.y0 > 60 && r.y0 < 140 && r.x0 < 800 && /[A-Z]{2}/.test(r.t)
    && !/CHARACTERS|BIOGRAPHY/.test(r.t.toUpperCase())).sort((a, b) => (b.y1 - b.y0) - (a.y1 - a.y0))[0];
  res.name = titleRow ? titleRow.t.trim() : '';

  // Biography: labelled lines in the right-hand column.
  const bioHead = find(rows, 'BIOGRAPHY');
  const bioX = bioHead ? bioHead.x0 - 15 : 860 + dx;
  const hist = find(rows, 'HISTORY');
  const bioRows = rows.filter(r => r.x0 >= bioX && r.y0 > (bioHead ? bioHead.y1 - 4 : 140) && r.y0 < (hist ? hist.y0 : 420))
    .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const bioText = bioRows.map(r => r.t).join(' ').replace(/\s+/g, ' ');
  const FIELDS = ['Real Name', 'Height', 'Weight', 'Gender', 'Eyes', 'Hair', 'Size', 'Distinguishing Features', 'Occupation', 'Origin', 'Teams', 'Team', 'Base'];
  // The X-Men book prints "Team:" where the core prints "Teams:"; both mean the same field.
  // The X-Men scan loses the colon after a label now and then ("Real Name Jubilation Lee",
  // "Real NameVaries"), so a label with no colon still counts when a capital or a digit
  // follows it. Labels are capitalised, so "skin and hair" in a description never matches.
  // Except "Team", which is also a word in team names ("Team X").
  const COLON = '(?:\\s*:\\s*|\\s*(?=[A-Z0-9]))';
  const label = x => '(?<![A-Za-z])' + x.replace(' ', '\\s*') + '(?![a-z])' + (x === 'Team' ? '\\s*:\\s*' : COLON);
  FIELDS.forEach((f, i) => {
    const rest = FIELDS.filter(x => x !== f).map(label).join('|');
    const m = new RegExp(label(f) + '(.*?)(?=\\s*(?:' + rest + ')|$)').exec(bioText);
    if (m) res.bio[f] = m[1].trim();
  });
  // The OCR sometimes loses the colon after a label, leaving "Mutant TeamsExcalibur, X-Men"
  // as the origin. A label glued to a capital is still a label.
  Object.keys(res.bio).forEach(k => {
    const m = /^(.*?)\s*(?<![A-Za-z])(Teams?|Base|Gender|Size)(?=[A-Z])(.*)$/.exec(res.bio[k]);
    if (m && !res.bio[m[2]]) { res.bio[k] = m[1].trim(); res.bio[m[2]] = m[3].trim(); }
  });
  if (res.bio.Team && !res.bio.Teams) res.bio.Teams = res.bio.Team;
  delete res.bio.Team;

  const powersHead = rows.filter(r => r.t.trim() === 'POWERS' && r.y0 > 700)[0];
  const secs = bioSections(rows, bioX, powersHead ? powersHead.y0 : 1830);
  res.history = secs.history; res.personality = secs.personality; res.altForm = secs.altForm;

  // Speeds: "Run/Climb/Jump: 6" and the like, inside the Speed box.
  const speedHead = find(rows, 'SPEED');
  const speedRows = rows.filter(r => r.y0 >= (speedHead ? speedHead.y1 - 6 : 620) && r.y0 < 735
    && r.x0 >= 540 + dx - 10 && r.x0 < 730 + dx);
  speedRows.sort((a, b) => a.y0 - b.y0).forEach(r => {
    const m = /^([A-Za-z/ ]+?)\s*:\s*(\d+)/.exec(r.t);
    if (!m) return;
    m[1].split('/').forEach(k => { res.speeds[k.trim().toLowerCase()] = +m[2]; });
  });

  // Traits, Tags and Powers heads.
  const tHead = find(rows, 'TRAITS');
  const gHead = find(rows, 'TAGS');
  const pHead = find(rows, 'POWERS');
  const pY = pHead ? pHead.y0 : 1150;
  const known = t => LABEL_KEYS.has(squash(t)) || LABEL_KEYS.has(squash(String(t).split(/[:(]/)[0]));

  if (tHead) {
    const right = gHead ? gHead.x0 - 8 : tHead.x0 + 180;
    const col = columnLines(rows.filter(r => r.x0 >= tHead.x0 - 25 && r.x0 < right && (r.y0 + r.y1) / 2 > tHead.y1 && r.y0 < pY));
    res.traits = joinWraps(col, known);
  }
  if (gHead) {
    const right = bioHead ? bioX - 2 : gHead.x0 + 180;
    const col = columnLines(rows.filter(r => r.x0 >= gHead.x0 - 25 && r.x0 < right && (r.y0 + r.y1) / 2 > gHead.y1 && r.y0 < pY));
    res.tags = joinWraps(col, known);
  }

  // Iconic items and battle suits (the Avengers Expansion) sit in their own boxes, which
  // tools/pdftext.py marks; read them apart, and keep their lines out of the power columns.
  res.items = itemBoxes(pdf, rows);

  // Powers: below the rule, everything right of the Damage panel. Column heads are upper
  // case, and a column may stack several sets.
  const pow = rows.filter(r => r.box === undefined && r.boxLabel === undefined)
    .filter(r => r.y0 > (pHead ? pHead.y1 - 4 : 1170) && r.y1 < 1815 && r.x0 > 470 + dx
    && r.x1 < 1400 + dx && !/^\d{1,3}$/.test(r.t.trim()) && !/CHARACTERS?|CTERS|ACTERS/.test(r.t));
  const heads = pow.filter(r => isHead(r.t.trim()) && !POWER_KEYS.has(squash(r.t)));
  // Columns come from where ALL the lines start, not only the headings: a column with no
  // heading of its own continues the set at the foot of the column before it (Cable's
  // third column is still Telepathy), so the set carries across, left to right.
  const starts = [...new Set(pow.map(r => Math.round(r.x0)))].sort((a, b) => a - b);
  const colX = [];
  starts.forEach(x => { if (!colX.length || x - colX[colX.length - 1] > 120) colX.push(x); });
  const colOf = r => { let c = 0; colX.forEach((x, i) => { if (r.x0 >= x - 30) c = i; }); return c; };
  let cur = null;
  colX.forEach((x, ci) => {
    const inCol = pow.filter(r => colOf(r) === ci).sort((a, b) => a.y0 - b.y0);
    let buf = [];
    const flush = () => {
      if (!cur) return;
      joinWraps(buf, t => POWER_KEYS.has(squash(t)) || POWER_KEYS.has(squash(String(t).split(':')[0]))
        || POWER_KEYS.has(squash(String(t).split('(')[0]))).forEach(t => res.powers.push({ set: cur, name: t }));
      buf = [];
    };
    inCol.forEach(r => {
      if (heads.includes(r)) {
        const t = r.t.trim();
        if (t.startsWith('(') && cur && !buf.length) { cur += ' ' + t; return; }
        // A bracket still open carries on ("POWER CONTROL (LIMITED TO" / "TOUCHED OBJECTS)").
        const open = s => (s.match(/\(/g) || []).length > (s.match(/\)/g) || []).length;
        if (cur && !buf.length && open(cur)) { cur += ' ' + t; return; }
        // An element on its own line under ELEMENTAL CONTROL is the qualifier, its brackets lost.
        if (ELEMENTS.has(squash(t)) && cur && /CONTROLS?$/i.test(cur) && !buf.length) { cur += ' (' + t + ')'; return; }
        flush(); cur = t; return;
      }
      buf.push(r);
    });
    flush();
  });
  // A "Note:" paragraph printed with the powers (Havok's suit, Rogue's touch, the Cuckoos)
  // wraps onto whatever power sits above it. It is the character's rule, not a power: split
  // it off and keep it as the profile's note.
  res.notes = [];
  res.powers = res.powers.flatMap(x => {
    const m = /^(.*?)\s*\bNote\b\s*:?\s*(.+)$/.exec(x.name);
    if (!m) return [x];
    res.notes.push(m[2].trim());
    return m[1].trim() ? [{ ...x, name: m[1].trim() }] : [];
  });
  return res;
}

// ── the rules check ──────────────────────────────────────────────────────────
// An item's powers count as the character's own (Kid Juggernaut's Mighty 3 comes from his gem).
const itemPowers = p => (p.items || []).flatMap(it => it.powers.map(n => ({ name: n })));
// "Weapon: Range: Reach/10, Melee/Agility Damage Multiplier bonus: +1/+2." -> {melee:1, agility:2}
function weaponBonus(p) {
  const out = { melee: 0, agility: 0, ego: 0, logic: 0 };
  (p.items || []).forEach(it => it.powers.forEach(n => {
    // Avengers prints "Damage Multiplier bonus: +1", Secret Wars "Damage Multiplier: +2".
    const m = /^Weapon:.*?\b((?:Melee|Agility|Ego|Logic)(?:\/(?:Melee|Agility|Ego|Logic))*)\s+Damage\s+Multiplier(?:\s+bonus)?\s*:?\s*\+(\d+)(?:\/\+?(\d+))?/i.exec(n);
    if (!m) return;
    m[1].toLowerCase().split('/').forEach((a, k) => { out[a] = Math.max(out[a], +(k && m[3] ? m[3] : m[2])); });
  }));
  return out;
}

function tierOf(p, family) {
  let t = 0;
  p.powers.concat(itemPowers(p)).forEach(x => {
    const m = new RegExp('^' + family + '\\s*(\\d)').exec(x.name);
    if (m) t = Math.max(t, +m[1]);
  });
  return t;
}

function checkProfile(p) {
  const w = [];
  const score = a => p.abilities[a].score;
  const has = n => p.powers.some(x => squash(x.name).startsWith(squash(n)));
  const trait = n => p.traits.some(x => squash(x).startsWith(squash(n)));
  const tag = n => p.tags.some(x => squash(x).startsWith(squash(n)));

  if (p.rank == null) w.push('no rank');
  ABIL.forEach(a => {
    const c = p.abilities[a];
    ['score', 'def', 'check'].forEach(k => { if (c[k] == null) w.push(`${a} ${k} unread`); });
  });
  if (w.length) return w;

  const hp = Math.max(10, score('resilience') * 30);
  const fo = Math.max(10, score('vigilance') * 30) + (trait('Battle Ready') ? 30 : 0);
  if (p.health !== hp) w.push(`health ${p.health}, rules say ${hp}`);
  if (p.focus !== fo) w.push(`focus ${p.focus}, rules say ${fo}`);
  if (p.init !== score('vigilance')) w.push(`init ${p.init}, vigilance ${score('vigilance')}`);

  const hasKarma = tag('Heroic');
  if (hasKarma && p.karma !== p.rank) w.push(`karma ${p.karma} on a Heroic rank ${p.rank}`);

  const bonus = { melee: Math.max(tierOf(p, 'Mighty')), agility: tierOf(p, 'Accuracy'), ego: tierOf(p, 'Discipline'), logic: tierOf(p, 'Brilliance') };
  const growExp = tierOf(p, 'Grow');
  const wb = weaponBonus(p);
  Object.keys(bonus).forEach(a => { bonus[a] = Math.max(bonus[a], wb[a]); });   // the larger, as with any two bonuses
  Object.keys(p.damage).forEach(a => {
    const d = p.damage[a];
    if (d.mult == null || d.ability == null) { w.push(`${a} damage unread`); return; }
    if (d.ability !== score(a)) w.push(`${a} damage ability ${d.ability}, score ${score(a)}`);
    if (d.mult < p.rank) w.push(`${a} multiplier ${d.mult} below rank ${p.rank}`);
    const expect = p.rank + bonus[a];
    if (d.mult !== expect && !(a === 'melee' && growExp)) w.push(`${a} multiplier ${d.mult}, rank+tier says ${expect}`);
  });

  ABIL.forEach(a => {
    const c = p.abilities[a];
    // The defense can legitimately rest on another ability (Evasion, Brawling, Integrity,
    // Wisdom) or shift for size and Spider-Sense, so only a value no ability explains is a doubt.
    const candidates = ABIL.map(x => score(x) + 10);
    const near = candidates.some(v => Math.abs(c.def - v) <= 3);
    if (!near) w.push(`${a} defense ${c.def} unexplained`);
    if (c.check < score(a)) w.push(`${a} check ${c.check} below score ${score(a)}`);
  });

  const big = trait('Big') ? 1 : trait('Small') ? -1 : 0;
  const run = 5 + Math.floor(Math.max(0, score('agility')) / 5) + big;
  if (p.speeds.run !== undefined && p.speeds.run !== run && !has('Speed Run')) w.push(`run ${p.speeds.run}, rules say ${run}`);
  (p.witness || []).forEach(x => w.push(x));

  const sturdy = tierOf(p, 'Sturdy');
  if (sturdy && Math.abs(p.healthDR || 0) !== sturdy && !has('Reinforced Skeleton')) w.push(`health DR ${p.healthDR}, Sturdy ${sturdy}`);
  const uncanny = tierOf(p, 'Uncanny');
  if (uncanny && Math.abs(p.focusDR || 0) !== uncanny) w.push(`focus DR ${p.focusDR}, Uncanny ${uncanny}`);

  p.powers.forEach(x => {
    const n = squash(x.name), base = squash(String(x.name).split(/[:(]/)[0]);
    if (!POWER_KEYS.has(n) && !POWER_KEYS.has(base)) w.push(`power? "${x.name}" [${x.set}]`);
  });
  [...p.traits, ...p.tags].forEach(l => {
    const base = squash(String(l).split(/[:(]/)[0]);
    if (!LABEL_KEYS.has(squash(l)) && !LABEL_KEYS.has(base)) w.push(`label? "${l}"`);
  });
  // A power filed under the wrong heading resolves fine and ships wrong, so compare the
  // heading with the set the catalogue gives the power. A headless column (Cable's third,
  // still Telepathy) and a missed heading (Gambit's BASIC) both showed up only here.
  if (process.env.MMR_SETCHECK !== '0') p.powers.forEach(x => {
    const row = bullpen.powersData[x.name];
    if (!row || !x.set) return;
    const head = squash(String(x.set).replace(/\(.*$/, '').replace(/CONTROLS\b/i, 'CONTROL'));
    const sets = String(row.set || '').split(',').map(s => squash(s.replace(/:.*$/, '')));
    // Powers the books print under a second set that the catalogue does not record.
    const CROSS = { 'Banging Heads': ['SUPERSTRENGTH'], 'Astral Form': ['TELEPATHY'], 'Do This All Day': ['SHIELDBEARER'] };
    (CROSS[x.name] || []).forEach(s => sets.push(s));
    const ok = head === 'BASIC' ? sets.includes('STANDARD') : sets.includes(head) || sets.includes(head.replace(/S$/, '')) || sets.includes('STANDARD');
    if (!ok) w.push(`set? "${x.name}" under ${x.set}, catalogue says ${row.set}`);
  });
  if (!p.powers.length && !/CIVILIAN/i.test(p.name)) w.push('no powers read');
  if (!p.history.length) w.push('no history read');
  if (!p.personality.length) w.push('no personality read');
  return w;
}

// ── run ──────────────────────────────────────────────────────────────────────
const out = [];
for (const pdf of Object.keys(boxes).map(Number).sort((a, b) => a - b)) {
  const b = boxes[pdf];
  const t = parseText(pdf, b);
  const abilities = {};
  ABIL.forEach(a => {
    const c = b.abil[a];
    abilities[a] = { score: num(c.score), def: num(c.def), check: dash(c.check) ? null : num(c.check) };
  });
  const damage = {};
  ['melee', 'agility', 'ego', 'logic'].forEach(a => {
    damage[a] = { mult: num(b.dmg[a].mult), ability: num(b.dmg[a].ability) };
  });
  const dr = c => { if (dash(c)) return 0; const v = num(c); return v == null ? null : -Math.abs(v); };
  let p = {
    pdf, page: pdf - 1, name: t.name, rank: num(b.rank),
    karma: dash(b.karma) ? null : num(b.karma),
    health: num(b.health), healthDR: dr(b.healthDR),
    focus: num(b.focus), focusDR: dr(b.focusDR),
    init: num(b.init), initEdge: /E\s*$/i.test(String(b.init[0] || '')),
    abilities, damage, speeds: t.speeds, bio: t.bio,
    traits: t.traits, tags: t.tags, powers: t.powers, notes: t.notes, altForm: t.altForm, items: t.items,
    history: t.history, personality: t.personality,
  };
  p.witness = witnessCheck(pdf, b, p);
  const ov = overrides[pdf] || {};
  const { confirmed = [], powerFix, labelFix, ...fields } = ov;
  p = mergeDeep(p, fields);

  const unresolved = [];
  const label = x => (x.note ? x.name + (x.note.startsWith('(') ? ' ' : ': ') + x.note : x.name);
  const tr = resolveList(p.traits, CANON_LABEL, labelFix), tg = resolveList(p.tags, CANON_LABEL, labelFix);
  p.traits = tr.out.map(label); p.tags = tg.out.map(label);
  [...tr.bad, ...tg.bad].forEach(x => unresolved.push(`label? "${x}"`));
  const powers = [];
  p.powers.forEach(x => {
    if (powerFix && powerFix[x.name] === '') return;     // not a power at all (Shroud's note)
    const r = resolveAll(powerFix && powerFix[x.name] ? powerFix[x.name] : x.name, CANON_POWER);
    // A note the override supplied (Silence's Hell-Mark) survives resolving the bare name.
    if (r) r.forEach(o => powers.push({ set: x.set, name: o.name, note: o.note || (r.length === 1 ? x.note : undefined) }));
    else { powers.push(x); unresolved.push(`power? "${x.name}" [${x.set}]`); }
  });
  p.powers = powers;

  const doubts = checkProfile(p).filter(d => !/^(power|label)\?/.test(d)).concat(unresolved);
  p.doubts = doubts.filter(d => !confirmed.includes(d));
  p.confirmed = doubts.filter(d => confirmed.includes(d));
  (confirmed).filter(c => !doubts.includes(c)).forEach(c => p.doubts.push('stale override: ' + c));
  out.push(p);
}
// ── Rank X (Secret Wars) ─────────────────────────────────────────────────────
// Galactus, the Beyonders, the Molecule Man: too powerful for numbers, so the page has none.
// It prints a biography, History, a STANDARD BEHAVIOR section, Traits & Tags, and NARRATIVE
// ATTRIBUTES: Powers, Limitations and Items, every one of them narrative. Found by those
// headings on a page with no stat block. The names are checked against every book's
// narrative entries on disk (tools/label-entries.mjs), the way a power is against the Bullpen.
const NARRATIVE_NAMES = { powers: new Set(), limitations: new Set(), items: new Set() };
fs.readdirSync(path.join(bookDir, '..')).filter(d => /^\.book/.test(d)).forEach(d => {
  const f = path.join(bookDir, '..', d, 'labels.json');
  if (!fs.existsSync(f)) return;
  const L = JSON.parse(fs.readFileSync(f, 'utf8'));
  Object.keys(L.narrative || {}).forEach(n => NARRATIVE_NAMES.powers.add(squash(n)));
  Object.keys(L.limitations || {}).forEach(n => NARRATIVE_NAMES.limitations.add(squash(n)));
  Object.keys(L.narrativeItems || {}).forEach(n => NARRATIVE_NAMES.items.add(squash(n)));
});
// A list under a heading: an entry starts at the column's left edge, and its wrapped lines
// are indented under the bullet ("Connections: Cosmic" / "Beings").
function bulletList(rows) {
  if (!rows.length) return [];
  const left = Math.min(...rows.map(r => r.x0));
  const out = [];
  rows.sort((a, b) => a.y0 - b.y0).forEach(r => {
    const t = r.t.trim();
    if (out.length && (r.x0 - left > 8 || /^[a-z(]/.test(t))) out[out.length - 1] += (/-$/.test(out[out.length - 1]) ? '' : ' ') + t;
    else out.push(t);
  });
  return out.map(t => t.replace(/\s+/g, ' ').replace(/\s*:\s*/g, ': ').trim());
}
function parseRankX(pdf) {
  const rows = loadRows(pdf);
  const head = w => rows.find(r => squash(r.t) === w && r.t === r.t.toUpperCase());
  const behaviorHead = head('STANDARDBEHAVIOR'), narrHead = head('NARRATIVEATTRIBUTES');
  if (!behaviorHead || !narrHead || head('ABILITIES')) return null;
  const titleRow = rows.filter(r => r.y0 > 40 && r.y0 < 140 && r.x0 < 800 && /[A-Z]{2}/.test(r.t)
    && !/CHARACTERS|BIOGRAPHY/.test(r.t.toUpperCase())).sort((a, b) => (b.y1 - b.y0) - (a.y1 - a.y0))[0];
  const bioHead = head('BIOGRAPHY'), hist = head('HISTORY');
  const bioX = bioHead.x0 - 15;
  const bioText = rows.filter(r => r.x0 >= bioX && r.y0 > bioHead.y1 - 4 && r.y0 < hist.y0)
    .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0).map(r => r.t).join(' ').replace(/\s+/g, ' ');
  const FIELDS = ['Other Names', 'Real Name', 'Height', 'Weight', 'Eyes', 'Hair', 'Gender', 'Size', 'Distinguishing Features',
    'Occupation', 'Origin', 'Associates', 'Teams', 'Base'];
  const bio = {};
  FIELDS.forEach(f => {
    const rest = FIELDS.filter(x => x !== f).map(x => '(?<![A-Za-z])' + x + '\\s*:').join('|');
    const m = new RegExp('(?<![A-Za-z])' + f + '\\s*:\\s*(.*?)(?=\\s*(?:' + rest + ')|$)').exec(bioText);
    if (m) bio[f] = m[1].trim();
  });
  // Down to the foot of the page, so the page number at the bottom is not prose.
  // Read to the foot of the page, without the page number printed there ("221").
  const secs = bioSections(rows.filter(r => !/^\d{1,3}$/.test(r.t.trim())), bioX, 1830);
  // Traits & Tags: two columns between their heading and NARRATIVE ATTRIBUTES, left of the bio.
  const tHead = head('TRAITS'), gHead = head('TAGS');
  const inPanel = (r, top, bottom) => r.x0 < bioX && (r.y0 + r.y1) / 2 > top && r.y0 < bottom;
  const traits = bulletList(rows.filter(r => inPanel(r, tHead.y1, narrHead.y0) && r.x0 >= tHead.x0 - 25 && r.x0 < gHead.x0 - 10));
  const tags = bulletList(rows.filter(r => inPanel(r, gHead.y1, narrHead.y0) && r.x0 >= gHead.x0 - 25));
  // Narrative attributes: POWERS on the left, LIMITATIONS and ITEMS stacked on the right.
  const heads = rows.filter(r => r.y0 > narrHead.y1 && r.x0 < bioX && ['POWERS', 'LIMITATIONS', 'ITEMS'].includes(squash(r.t)) && r.t === r.t.toUpperCase());
  const cols = [...new Set(heads.map(h => Math.round(h.x0)))].sort((a, b) => a - b);
  const colOf = x => { let c = 0; cols.forEach((cx, i) => { if (x >= cx - 25) c = i; }); return c; };
  const lists = { POWERS: [], LIMITATIONS: [], ITEMS: [] };
  heads.forEach(h => {
    const c = colOf(h.x0);
    const below = heads.filter(o => o !== h && colOf(o.x0) === c && o.y0 > h.y0).map(o => o.y0);
    const bottom = below.length ? Math.min(...below) : 1830;
    lists[squash(h.t)] = bulletList(rows.filter(r => !heads.includes(r) && r.x0 < bioX && colOf(r.x0) === c
      && (r.y0 + r.y1) / 2 > h.y1 && r.y0 < bottom && !/^\d{1,3}$/.test(r.t.trim())));
  });
  return {
    pdf, page: pdf - 1, name: titleRow ? titleRow.t.trim() : '', rankX: true, rank: 'X', bio,
    history: secs.history, behavior: secs.behavior, traits, tags,
    powers: lists.POWERS.map(n => ({ set: 'Narrative', name: n })), limitations: lists.LIMITATIONS, narrativeItems: lists.ITEMS,
  };
}
const rankXPages = fs.readdirSync(path.join(bookDir, 'ocr')).map(f => +(/^p(\d+)\.json$/.exec(f) || [])[1]).filter(n => n && !boxes[n]).sort((a, b) => a - b);
for (const pdf of rankXPages) {
  let p = parseRankX(pdf);
  if (!p) continue;
  const { confirmed = [], labelFix, powerFix, ...fields } = overrides[pdf] || {};
  p = mergeDeep(p, fields);
  const doubts = [];
  const tr = resolveList(p.traits, CANON_LABEL, labelFix), tg = resolveList(p.tags, CANON_LABEL, labelFix);
  const label = x => (x.note ? x.name + (x.note.startsWith('(') ? ' ' : ': ') + x.note : x.name);
  p.traits = tr.out.map(label); p.tags = tg.out.map(label);
  [...tr.bad, ...tg.bad].forEach(x => doubts.push(`label? "${x}"`));
  const known = (set, n) => set.has(squash(n)) || set.has(squash(String(n).replace(/\s*\(.*$/, '')));
  p.powers.forEach(x => { if (!known(NARRATIVE_NAMES.powers, x.name)) doubts.push(`narrative power? "${x.name}"`); });
  p.limitations.forEach(n => { if (!known(NARRATIVE_NAMES.limitations, n)) doubts.push(`limitation? "${n}"`); });
  p.narrativeItems.forEach(n => { if (!known(NARRATIVE_NAMES.items, n)) doubts.push(`narrative item? "${n}"`); });
  if (!p.history.length) doubts.push('no history');
  if (!p.behavior.length) doubts.push('no standard behavior');
  if (!p.powers.length) doubts.push('no narrative powers');
  p.doubts = doubts.filter(d => !confirmed.includes(d));
  p.confirmed = doubts.filter(d => confirmed.includes(d));
  confirmed.filter(c => !doubts.includes(c)).forEach(c => p.doubts.push('stale override: ' + c));
  out.push(p);
}
out.sort((a, b) => a.pdf - b.pdf);

// Where the whole-page pass also read a number in a box, the two must agree.
function witnessCheck(pdf, b, p) {
  const rows = loadRows(pdf), dx = b.dx || 0, dy = b.dy || 0, w = [];
  const at = (x0, y0, x1, y1) => {
    const hit = rows.filter(r => /^[-+]?\d+$/.test(r.t.trim())).filter(r => {
      const cx = (r.x0 + r.x1) / 2 - dx, cy = (r.y0 + r.y1) / 2 - dy;
      return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
    });
    return hit.length ? parseInt(hit[0].t, 10) : null;
  };
  const cmp = (label, val, seen) => { if (seen !== null && val !== null && seen !== val) w.push(`${label} box ${val}, page pass ${seen}`); };
  const ROW = [[778, 842], [870, 934], [962, 1026], [1055, 1119], [1147, 1211], [1240, 1304]];
  const DEF = [[792, 852], [884, 944], [976, 1036], [1068, 1128], [1160, 1220], [1252, 1312]];
  const DMG = [[1393, 1448], [1487, 1542], [1581, 1636], [1675, 1730]];
  cmp('rank', p.rank, at(565, 197, 665, 280));
  cmp('health', p.health, at(575, 322, 722, 378));
  cmp('focus', p.focus, at(575, 472, 722, 528));
  cmp('init', p.init, at(738, 636, 840, 692));
  ABIL.forEach((a, i) => {
    cmp(a + ' score', p.abilities[a].score, at(118, ROW[i][0], 192, ROW[i][1]));
    cmp(a + ' defense', p.abilities[a].def, at(232, DEF[i][0], 320, DEF[i][1]));
    cmp(a + ' check', p.abilities[a].check, at(360, DEF[i][0], 448, DEF[i][1]));
  });
  ['melee', 'agility', 'ego', 'logic'].forEach((a, i) => {
    cmp(a + ' mult', p.damage[a].mult, at(198, DMG[i][0], 272, DMG[i][1]));
    cmp(a + ' dmg ability', p.damage[a].ability, at(355, DMG[i][0], 432, DMG[i][1]));
  });
  return w;
}
function mergeDeep(a, b) {
  const r = Array.isArray(a) ? b : { ...a };
  if (Array.isArray(a)) return r;
  Object.keys(b).forEach(k => {
    r[k] = (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k]) ? mergeDeep(a[k], b[k]) : b[k];
  });
  return r;
}

fs.writeFileSync(path.join(bookDir, 'profiles.json'), JSON.stringify(out, null, 1));
console.log('confirmed against the scan:', out.reduce((n, p) => n + p.confirmed.length, 0), 'oddities on', out.filter(p => p.confirmed.length).length, 'pages');
const clean = out.filter(p => !p.doubts.length);
console.log(`${out.length} profiles; ${clean.length} with no doubts; ${out.length - clean.length} to check`);
const kinds = {};
out.forEach(p => p.doubts.forEach(d => { const k = d.replace(/["\d].*$/, '').trim().split(' ').slice(0, 2).join(' '); kinds[k] = (kinds[k] || 0) + 1; }));
console.log(Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`).join(' | '));
out.filter(p => p.doubts.length).forEach(p => console.log(`p${p.page} ${p.name}: ${p.doubts.join('; ')}`));
