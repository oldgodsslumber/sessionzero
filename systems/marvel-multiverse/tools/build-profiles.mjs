// One-shot: .book/profiles.json -> profiles.js, the file that ships. Stats, labels, History
// and Personality; no art. Refuses to write while a doubt stands.
//
// usage: node tools/build-profiles.mjs <.book dir> <out file>                 (the Core Rulebook)
//        node tools/build-profiles.mjs <.book-xmen dir> <out file> xmen     (an expansion)
// An expansion's file ADDS to MMR_PROFILES (it loads after profiles.js and before own.js
// freezes the list), and every row carries `book`, so a page number says whose page it is.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVocab, cleanParagraph, suspects } from './prose.mjs';

const [, , bookDir, outFile, bookKey] = process.argv;
const BOOKS = { spiderverse: 'Spider-Verse Expansion', xmen: 'X-Men Expansion', avengers: 'Avengers Expansion', secretwars: 'Secret Wars Expansion' };
if (bookKey && !BOOKS[bookKey]) throw new Error('unknown book ' + bookKey);
const P = JSON.parse(fs.readFileSync(path.join(bookDir, 'profiles.json'), 'utf8'));

const vocab = buildVocab(path.join(bookDir, 'book.txt'), path.join(bookDir, 'words.txt'));
const here = path.dirname(fileURLToPath(import.meta.url));
const raw = JSON.parse(fs.readFileSync(path.join(here, 'prose-fixes.json'), 'utf8'));
const fixes = { keep: new Set(raw.keep), fixes: raw.fixes };
const splits = [], rare = new Map();
const prose = paras => paras.map(lines => cleanParagraph(lines, vocab, fixes, splits)).join('\n\n');

const doubted = P.filter(p => p.doubts.length);
if (doubted.length) {
  doubted.forEach(p => console.log(`p${p.page} ${p.name}: ${p.doubts.join('; ')}`));
  console.error(doubted.length + ' profiles still in doubt; nothing written');
  process.exit(1);
}

// What title case cannot work out.
const WORDS = {
  'S.H.I.E.L.D.': 'S.H.I.E.L.D.', 'A.I.M.': 'A.I.M.', 'M.O.D.O.K.': 'M.O.D.O.K.', "T'CHALLA": "T'Challa",
  'MCCOY': 'McCoy', "O'HARA": "O'Hara", 'JR.': 'Jr.', 'X': 'X', '2099': '2099', 'THE': 'the', 'GOD': 'God',
  'OF': 'of',                                       // "Kraven the Hunter (Last Son of Kraven)"
};
const NAME_FIX = {
  'MISTYKNIGHT': 'Misty Knight', 'A.I.M.AGENT': 'A.I.M. Agent', 'S.H.I.E.L.D.AGENT': 'S.H.I.E.L.D. Agent',
  'DOCTOR OCTOPUS (OTTO OCTAVIUS)E': 'Doctor Octopus (Otto Octavius)',
  'NOCTURNE(EARTH-2182)': 'Nocturne (Earth-2182)', 'MASTER OF THE WORLD': 'Master of the World',
  'MOIRA MACTAGGERT': 'Moira MacTaggert',
};
function titleName(raw) {
  const u = String(raw).toUpperCase().trim();
  if (NAME_FIX[u]) return NAME_FIX[u];
  return u.split(' ').map((w, i) => {
    const bare = w.replace(/^\(/, '').replace(/\)$/, '');
    const open = w.startsWith('(') ? '(' : '', close = w.endsWith(')') ? ')' : '';
    if (WORDS[bare] && (i > 0 || bare !== 'THE')) return open + WORDS[bare] + close;
    const t = bare.toLowerCase().replace(/(^|[-'.])([a-z])/g, (m, a, b) => a + b.toUpperCase());
    return open + t + close;
  }).join(' ');
}
const SET_WORDS = /[A-Za-z]+/g;
function titleSet(raw) {
  return String(raw).replace(/\*/g, '').replace(/ELEMENTAL CONTROLS/i, 'ELEMENTAL CONTROL').replace(/^ILLUSIONS\b/i, 'ILLUSION').trim()
    .replace(SET_WORDS, w => w[0].toUpperCase() + w.slice(1).toLowerCase());
}
function tidy(s) {
  return String(s || '').replace(/(?<=[a-z])\.(?=[A-Z][a-z])/g, ', ').replace(/(?<=[A-Z]\.)(?=[A-Z][a-z])/g, ' ').replace('S.H.I.E.L.D. U.S.', 'S.H.I.E.L.D., U.S.').replace(/,(?=\S)(?!(?<=\d,)\d)/g, ', ').replace(/:(?=\S)/g, ': ').replace(/;(?=\S)/g, '; ')   // the comma rule spares "1,000,000"
    .replace(/([a-z])- ([a-z])/g, '$1$2')            // a line-end hyphen: "Brotherhood of Evil Mu- tants"
    .replace(/\s+/g, ' ').trim() || null;
}
// A list (teams, origins) wraps across lines, and the scan loses the comma at the wrap:
// "X-MenX-Corp", "S.H.I.E.L.DX-Men", "Magic: SorceryMutant", "Horsemen of Apocalypse Quiet Council".
function tidyList(s) {
  const t = String(s || '')
    .replace(/S\.H\.I\.E\.L\.D\.?(?=[A-Z])/g, 'S.H.I.E.L.D., ')
    .replace(/([a-z)])(?=[A-Z])/g, '$1, ')
    .replace(/(?<=[A-Za-z]) (?=(?:Quiet Council|Beta Flight|Gamma Flight)\b)/g, ', ')
    // A hyphenated name broken at the line end keeps its hyphen: "Spider- Army", "Spider - Society".
    .replace(/([A-Za-z]) ?- (?=[A-Z])/g, '$1-')
    .replace(/\bGwen, Hive\b/g, 'GwenHive');          // one word in print (Gwenpool's team)
  return tidy(t);
}
// OCR loses quote marks and the spaces round them: Matthew Matt"Murdock, Susan"Sue"Storm.
function tidyName(s) {
  const t = String(s || '').trim(), n = (t.match(/"/g) || []).length;
  if (/\bSt\.(?=[A-Z])/.test(t)) return tidyName(t.replace(/\bSt\.(?=[A-Z])/g, 'St. '));   // "St.Croix", "St.John"
  if (n === 2) return t.replace(/\s*"\s*([^"]+?)\s*"\s*/, ' "$1" ').trim();
  if (n === 1) return t.replace(/(\S+?)\s*"\s*/, '"$1" ').trim();
  return t;
}
const spaced = s => String(s).replace(/\/\s+/g, '/').replace(/([a-z])\.(?=[A-Z][a-z])/g, '$1. ').replace(/,(?=[A-Za-z])/g, ', ');
const slug = n => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const rows = P.map(p => {
  const name = p.name.length && /^[A-Z]/.test(p.name) ? titleName(p.name) : p.name;
  const tags = p.tags.join('|');
  const kind = /(^|\|)Heroic/.test(tags) ? 'hero' : /(^|\|)Villainous/.test(tags) ? 'villain' : 'other';
  // Rank X (Secret Wars): no numbers at all. Its biography names Other Names and Associates
  // where a hero's names a Real Name and Teams, its STANDARD BEHAVIOR says how it acts, and
  // every power, limitation and item is narrative. A row of its own shape, marked rankX.
  if (p.rankX) {
    const row = {
      id: slug(name), name, page: p.page, ...(bookKey ? { book: bookKey } : {}), kind, rank: 'X', rankX: true,
      otherNames: tidyName(p.bio['Other Names']), origin: tidyList(p.bio.Origin), size: tidy(p.bio.Size),
      associates: tidyList(p.bio.Associates), base: tidy(p.bio.Base),
      history: prose(p.history), behavior: prose(p.behavior),
      traits: p.traits.map(spaced), tags: p.tags.map(spaced),
      powers: p.powers.map(x => ({ set: 'Narrative', name: spaced(x.name) })),
      limitations: p.limitations.map(spaced), narrativeItems: p.narrativeItems.map(spaced),
    };
    Object.keys(row).forEach(k => { if (row[k] === null || row[k] === undefined) row[k] = ''; });
    return row;
  }
  const row = {
    id: slug(name), name, page: p.page, ...(bookKey ? { book: bookKey } : {}), kind, rank: p.rank, karma: p.karma == null ? 0 : p.karma,
    health: p.health, healthDR: p.healthDR, focus: p.focus, focusDR: p.focusDR,
    init: p.init, initEdge: p.initEdge, speeds: p.speeds,
    abilities: p.abilities, damage: p.damage,
    realName: tidyName(p.bio['Real Name']).replace(/\(a\.k\.a[.,]\s*/, '(a.k.a. '), origin: tidyList(p.bio.Origin), occupation: tidy(p.bio.Occupation),
    size: tidy(p.bio.Size), teams: tidyList(String(p.bio.Teams || '').replace(/(\w)'(?=[A-Z])/g, "$1' ")), base: tidy(p.bio.Base),
    history: prose(p.history), personality: prose(p.personality),
    traits: p.traits.map(spaced), tags: p.tags.map(spaced),
    powers: p.powers.map(x => ({ set: titleSet(x.set), name: spaced(x.name + (x.note ? (/^[(\[]/.test(x.note) ? ' ' : ': ') + x.note : '')) })),
  };
  // Iconic items and battle suits (the Avengers Expansion): the boxes printed beside the
  // powers, as printed. The item's powers count as the character's own; the box says what
  // grants them. Only where a page prints one, so the other books' rows are unchanged.
  if (p.items && p.items.length) row.items = p.items.map(it => {
    const o = { kind: it.kind, name: titleName(it.name).replace(/'S\b/g, "'s"), powers: it.powers.map(spaced), restrictions: it.restrictions.map(spaced) };
    ['traits', 'tags'].forEach(k => { if (it[k] && it[k].length) o[k] = it[k].map(spaced); });
    if (it.origin) o.origin = tidy(it.origin);
    o.value = tidy(it.value);
    if (it.note) o.note = tidy(it.note);     // Secret Wars: a line across the foot of the box
    return o;
  });
  // A hand-written note in the overrides wins; otherwise what the page prints: its Alternate
  // Form section (the key to any "5/6" in the stat block), then any "Note:" with the powers.
  if (p.formNote) row.formNote = p.formNote;
  else {
    const parts = [...(p.altForm && p.altForm.length ? [prose(p.altForm)] : []), ...(p.notes || []).map(n => prose([[n]]))];
    if (parts.length) row.formNote = parts.join('\n\n');
  }
  Object.keys(row).forEach(k => { if (row[k] === null || row[k] === undefined) row[k] = ''; });
  return row;
});
rows.forEach(r => suspects(r.history + ' ' + (r.personality || '') + ' ' + (r.behavior || ''), vocab).forEach(w => rare.set(w, r.page)));
// A hero printed in two books is two different write-ups (the Spider-Verse book's Venom is not
// the core's), so both ship; the expansion's id carries the book to stay unique, and alsoIn
// names the other book. Checked against the core and every other book's file.
if (bookKey) {
  const pack = path.join(here, '..');
  // Only the books before this one (tools/expansions.json is in publication order): the
  // later book is the one whose ids take the suffix, whichever is rebuilt first.
  const order = Object.keys(JSON.parse(fs.readFileSync(path.join(here, 'expansions.json'), 'utf8'))).filter(k => k !== '_');
  if (!order.includes(bookKey)) throw new Error(bookKey + ' is not in tools/expansions.json');
  const earlier = order.slice(0, order.indexOf(bookKey));
  const files = ['profiles.js', ...earlier.map(k => 'profiles-' + k + '.js').filter(x => fs.existsSync(path.join(pack, x)))];
  const taken = new Map();
  files.forEach(file => {
    const book = file === 'profiles.js' ? 'core' : file.slice(9, -3);
    [...fs.readFileSync(path.join(pack, file), 'utf8').matchAll(/\{"id":"([^"]+)"/g)].forEach(m => taken.set(m[1], book));
  });
  rows.forEach(r => { if (taken.has(r.id)) { r.alsoIn = taken.get(r.id); r.id += '-' + bookKey; } });
}
const ids = new Set(rows.map(r => r.id));
if (ids.size !== rows.length) throw new Error('duplicate ids');

const body = rows.map(r => '  ' + JSON.stringify(r)).join(',\n');
const out = bookKey ? `// systems/marvel-multiverse/profiles-${bookKey}.js — the ${BOOKS[bookKey]}'s character profiles.
// GENERATED by tools/build-profiles.mjs. To correct a row, edit tools/profile-overrides-${bookKey}.json.
//
// Loads after profiles.js and ADDS to its list. Numbers are as printed, including the book's
// own inconsistencies; the overrides file lists each one, checked against the page.
// page is the printed page number in this book; alsoIn names another book that prints a
// hero of the same name (a different write-up, so both ship).
MMR_PROFILES.push(
${body},
);
` : `// systems/marvel-multiverse/profiles.js — the Core Rulebook's character profiles (Chapter 8).
// GENERATED by tools/build-profiles.mjs. To correct a row, edit tools/profile-overrides.json.
//
// Numbers are as printed in the corrected (text PDF) printing, including the book's own
// inconsistencies; the overrides file lists each one, checked against the page.
// page is the printed page number.
const MMR_PROFILES = [
${body},
];
`;
fs.writeFileSync(outFile, out);
console.log(rows.length, 'profiles written;', (out.length / 1024).toFixed(0) + ' KB');
console.log('words:', rows.reduce((n, r) => n + (r.history + ' ' + r.personality).split(/\s+/).length, 0));
console.log('split', splits.length, 'run-together words:', [...new Set(splits)].join('; '));
console.log('rare, to read:', [...rare].map(([w, p]) => w + ' (p' + p + ')').join('; '));
