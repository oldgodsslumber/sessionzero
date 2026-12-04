// tools/build-book-rules.mjs — generates ../rules.js: the rules outside the power, trait
// and tag rows. That covers origins, team maneuvers, conditions, gear and vehicles,
// Getting Schooled, and each book's rules sections (Mental Duels, the Danger Room,
// infections and so on).
//
// usage: node tools/build-book-rules.mjs .book <pack dir>
//
// WHERE EACH ROW COMES FROM (the rules pass, 2026-12-04):
//   The Bullpen (.book/bullpen-all.json) is the base, as it is for powers: its origins,
//   named maneuvers, condition chips, vehicles and weapons, marked source:"bullpen" until
//   a book on disk prints them. Then each book's tools/book-rules/<book>.json is laid on in
//   publication order (tools/expansions.json). A book row replaces the Bullpen's, and a
//   later book's row replaces an earlier one, keeping the earlier one under alt[book].
//
//   The rules files are the books' rules in our words with their page numbers, not the
//   books' text: they are read off the page by hand during the rules pass, and each one
//   ends with `bullpenChecks`, the verdict on every Bullpen row that book touches.
//
// Every power, trait and tag an origin or vehicle names must resolve in powers.js /
// traits.js, or this refuses to write.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';

const [bookDir, outDir] = process.argv.slice(2);
if (!bookDir || !outDir) {
  console.error('usage: node tools/build-book-rules.mjs .book <pack dir>');
  process.exit(2);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const BP = JSON.parse(fs.readFileSync(path.join(bookDir, 'bullpen-all.json'), 'utf8'));
const ORDER = ['core'].concat(Object.keys(JSON.parse(fs.readFileSync(path.join(here, 'expansions.json'), 'utf8'))).filter(k => k !== '_'));
const BOOKS = ORDER.map(k => {
  const f = path.join(here, 'book-rules', k + '.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}).filter(Boolean);

// The catalogues the names must resolve in.
const load = f => {
  const g = {};
  new Function('g', fs.readFileSync(path.join(outDir, f), 'utf8').replace(/^const (\w+) =/gm, 'g.$1 =') + '\n')(g);
  return g;
};
const CAT = Object.assign({}, load('powers.js'), load('traits.js'));
// The profile ids a later book's note can point at.
const PROFILE_IDS = new Set();
fs.readdirSync(outDir).filter(f => /^profiles.*\.js$/.test(f)).forEach(f => {
  for (const m of fs.readFileSync(path.join(outDir, f), 'utf8').matchAll(/\{"id":"([^"]+)"/g)) PROFILE_IDS.add(m[1]);
});
const problems = [];
const baseOf = n => String(n).replace(/\s*\(.*\)\s*$/, '').trim();
const has = (table, n) => !!(table[n] || table[baseOf(n)] || table[String(n).split(':')[0].trim()]);
const isPower = n => has(CAT.MMR_POWER_RULES, n);

// ─── the Bullpen's base rows ─────────────────────────────────────────────────
const origins = {}, maneuvers = {}, conditions = {}, gear = {}, vehicles = {};
Object.keys(BP.originsData).forEach(name => {
  const o = BP.originsData[name];
  const row = { source: 'bullpen' };
  ['tags', 'traits', 'powers', 'occupations', 'narrativePowers', 'narrativeLimitations'].forEach(k => { if (o[k] && o[k].length) row[k] = o[k].slice(); });
  if (o.traitNotes) row.traitNotes = Object.assign({}, o.traitNotes);
  if (o.minRank) row.minRank = o.minRank;
  if (o.rankXOnly) row.rankXOnly = true;
  if (o.note) row.text = o.note;
  origins[name] = row;
});
(BP.NAMED || []).forEach(m => {
  maneuvers[m.name] = { team: m.team, type: m.type, level: m.level, effect: m.effect, source: 'bullpen' };
  if (m.once) maneuvers[m.name].once = m.once;
});
(BP._CONDITIONS || []).forEach(c => { conditions[c.name] = { effect: c.desc, source: 'bullpen' }; });
Object.keys(BP.hqCommonWeaponsData || {}).forEach(n => {
  const w = BP.hqCommonWeaponsData[n];
  gear[n] = { kind: 'weapon', range: w.range, bonus: w.bonusLabel, source: 'bullpen' };
});
// Headquarters traits and tags (the Avengers Expansion confirms all 36, p. 124); starships add
// their own in Secret Wars.
const hqTraits = {}, hqTags = {};
Object.keys(BP.hqTraitsData || {}).forEach(n => {
  const t = BP.hqTraitsData[n];
  hqTraits[n] = { effect: t.effect, source: 'bullpen' };
  if (t.downtime) hqTraits[n].downtime = t.downtime;
  if (t.maxTimes) hqTraits[n].maxTimes = t.maxTimes;
});
Object.keys(BP.hqTagsData || {}).forEach(n => { hqTags[n] = { effect: BP.hqTagsData[n].effect, source: 'bullpen' }; });
Object.keys(BP.hqVehicleTemplates || {}).forEach(n => {
  const v = BP.hqVehicleTemplates[n];
  vehicles[n] = { speed: v.speed, mode: v.speedMode, health: v.maxHp, size: v.size, powers: v.powers.slice(), source: 'bullpen' };
  if (v.passengers) vehicles[n].passengers = v.passengers;
  if (v.vtol) vehicles[n].vtol = true;
});

// ─── the books, in publication order ─────────────────────────────────────────
const sections = {}, notes = {}, checks = [], profileNotes = {}, powerNotes = {}, items = {};
let schooling = null;
const report = [];
function lay(table, row, book, what) {
  const name = row.name;
  const old = table[name];
  const out = Object.assign({}, row, { book: book });
  delete out.name;
  if (old && old.book && old.book !== book) {
    out.alt = Object.assign({}, old.alt || {}, { [old.book]: Object.assign({}, old, { alt: undefined }) });
    out.updates = old.book;
  }
  table[name] = out;
  return old ? (old.source === 'bullpen' ? 'confirmed' : 'updated') : 'new';
}
BOOKS.forEach(b => {
  const k = b.book, n = {};
  const count = w => { n[w] = (n[w] || 0) + 1; };
  (b.origins || []).forEach(r => count('origins ' + lay(origins, r, k)));
  (b.maneuvers || []).forEach(r => count('maneuvers ' + lay(maneuvers, r, k)));
  (b.conditions || []).forEach(r => count('conditions ' + lay(conditions, r, k)));
  (b.gear || []).forEach(r => count('gear ' + lay(gear, r, k)));
  (b.vehicles || []).forEach(r => count('vehicles ' + lay(vehicles, r, k)));
  (b.hqTraits || []).forEach(r => count('headquarters traits ' + lay(hqTraits, r, k)));
  (b.hqTags || []).forEach(r => count('headquarters tags ' + lay(hqTags, r, k)));
  (b.rules || []).forEach(r => {
    const id = r.id, old = sections[id];
    sections[id] = Object.assign({}, r, { book: k });
    delete sections[id].id;
    // A reprint in a later book wins, keeping the earlier wording, like the rows.
    if (old) {
      sections[id].alt = Object.assign({}, old.alt || {}, { [old.book]: Object.assign({}, old, { alt: undefined }) });
      sections[id].reprints = old.book;
    }
    count('rules sections' + (old ? ' updated' : ''));
  });
  ['maneuverRules', 'conditionRules', 'originRules', 'vehicleRules', 'gearRules'].forEach(key => {
    if (!b[key]) return;
    (notes[key] = notes[key] || []).push(...[].concat(b[key]).map(x => Object.assign({ book: k }, x)));
  });
  (b.profileNotes || []).forEach(r => r.ids.forEach(id => {
    if (!PROFILE_IDS.has(id)) problems.push(k + ' note for a profile that does not exist: ' + id);
    (profileNotes[id] = profileNotes[id] || []).push({ book: k, page: r.page, title: r.title, text: r.text });
    count('profile notes');
  }));
  // A later book's change to a printed power (the Spider-Verse's webbing TN, the thrown
  // shield's return): shown under that power's rule, never rewriting the book's own words.
  (b.powerNotes || []).forEach(r => r.powers.forEach(p => {
    if (!isPower(p)) problems.push(k + ' power note for a power that does not exist: ' + p);
    (powerNotes[p] = powerNotes[p] || []).push({ book: k, page: r.page, title: r.title, text: r.text });
    count('power notes');
  }));
  // Iconic items and battle suits as each book prints them. "See Mjolnir" entries take the
  // stats of the item they name, keeping their own name, page and description.
  (b.items || []).forEach(r => {
    const row = Object.assign({ book: k }, r);
    delete row.name;
    if (items[r.name]) problems.push(k + ' prints the item ' + r.name + ' twice');
    items[r.name] = row;
    count('items');
  });
  if (b.schooling) schooling = Object.assign({ book: k }, b.schooling);
  (b.bullpenChecks || []).forEach(c => checks.push(Object.assign({ book: k }, c)));
  report.push(k + ': ' + Object.keys(n).sort().map(w => n[w] + ' ' + w).join(', '));
});

// ─── every name must mean something ──────────────────────────────────────────
Object.keys(origins).forEach(o => {
  const r = origins[o];
  (r.powers || []).forEach(p => { if (!isPower(p)) problems.push('origin ' + o + ': power ' + p + ' resolves to nothing'); });
  (r.traits || []).forEach(t => { if (!has(CAT.MMR_TRAIT_RULES, t)) problems.push('origin ' + o + ': trait ' + t + ' resolves to nothing'); });
  (r.tags || []).concat(r.suggestedTags || []).forEach(t => { if (!has(CAT.MMR_TAG_RULES, t)) problems.push('origin ' + o + ': tag ' + t + ' resolves to nothing'); });
});
Object.keys(vehicles).forEach(v => (vehicles[v].powers || []).forEach(p => {
  const name = baseOf(p).replace(/\s*\((?:Energy|Force)\)$/, '');
  if (!isPower(name)) problems.push('vehicle ' + v + ': power ' + p + ' resolves to nothing');
}));
// Items: every power resolves (an ordinary power or one of the item powers), the "see X"
// entries take X's stats, and the printed Power Value is checked against the arithmetic
// (items.js mmrItemValue: a numbered power counts at its number, minus restrictions, min 1).
const stripNotes = n => { let s = String(n).split(':')[0].trim(), t; do { t = s; s = s.replace(/\s*[([][^()[\]]*[)\]]\s*$/, '').trim(); } while (s !== t); return s; };
const itemPicks = line => {
  const m = /^Iconic Item:.*Power Value:?\s*(\d+)/i.exec(line);
  if (m) return +m[1];
  const t = /\s(\d+)$/.exec(stripNotes(line));
  return t ? Math.max(1, +t[1]) : 1;
};
const itemValues = [];
Object.keys(items).forEach(n => {
  const it = items[n];
  if (it.sameAs) {
    const src = items[it.sameAs];
    if (!src) { problems.push('item ' + n + ' is the same as ' + it.sameAs + ', which is not printed'); return; }
    ['kind', 'origin', 'powers', 'restrictions', 'value', 'tags'].forEach(f => { if (src[f] !== undefined && it[f] === undefined) it[f] = JSON.parse(JSON.stringify(src[f])); });
  }
  (it.powers || []).forEach(p => {
    const base = stripNotes(p);
    if (!isPower(base) && !has(CAT.MMR_ITEM_RULES, base) && !/^(Iconic Item|Grants Alternate Form)$/.test(base)) problems.push('item ' + n + ': power ' + p + ' resolves to nothing');
  });
  const calc = Math.max(1, (it.powers || []).reduce((s, p) => s + itemPicks(p), 0) - (it.restrictions || []).length);
  if (calc !== it.value) itemValues.push(n + ' (' + it.book + ' p. ' + it.page + '): printed ' + it.value + ', the arithmetic gives ' + calc);
});
// Every trait and tag a sample headquarters or starship names must have a row ("Shields ×2"
// is the Shields trait taken twice).
const hqBase = n => String(n).replace(/\s*×\d+$/, '').trim();
Object.keys(sections).forEach(id => (sections[id].hqProfiles || []).forEach(h => {
  (h.traits || []).forEach(t => { if (!hqTraits[hqBase(t)]) problems.push(id + ' ' + h.name + ': trait ' + t + ' resolves to nothing'); });
  (h.tags || []).forEach(t => { if (!hqTags[hqBase(t)]) problems.push(id + ' ' + h.name + ': tag ' + t + ' resolves to nothing'); });
}));
if (schooling && schooling.boxes.length !== 10) problems.push('the Schooling chart has ' + schooling.boxes.length + ' boxes, not 10');

if (problems.length) {
  console.error('REFUSING TO WRITE:');
  problems.forEach(p => console.error('  - ' + p));
  process.exit(1);
}

function emit(name, obj, comment) {
  const keys = Object.keys(obj).sort((a, b) => a.localeCompare(b));
  return comment + '\nconst ' + name + ' = {\n'
    + keys.map(k => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(obj[k]) + ',').join('\n') + '\n};\n';
}
const file = '// systems/marvel-multiverse/rules.js — GENERATED by tools/build-book-rules.mjs from the\n'
  + '// Bullpen\'s tables and tools/book-rules/<book>.json. Do not edit by hand: correct the\n'
  + '// book-rules file and rebuild. Rows a book prints carry book + page; rows only the\n'
  + '// Bullpen has carry source:"bullpen". The words are ours, the rules are the books\'.\n'
  + emit('MMR_ORIGINS', origins, '\n// Origins: what each grants (tags, traits, powers), suggests, and limits.')
  + emit('MMR_MANEUVERS', maneuvers, '\n// Team maneuvers by name, with the team that uses them.')
  + emit('MMR_CONDITIONS', conditions, '\n// Conditions.')
  + emit('MMR_GEAR', gear, '\n// Weapons, materials and equipment.')
  + emit('MMR_VEHICLES', vehicles, '\n// Vehicle profiles.')
  + emit('MMR_RULE_SECTIONS', sections, '\n// The books\' rules sections, by id.')
  + emit('MMR_HQ_TRAITS', hqTraits, '\n// Headquarters and starship traits, which the sample headquarters and starships name.')
  + emit('MMR_HQ_TAGS', hqTags, '\n// Headquarters and starship tags.')
  + '\n// Rules that frame a table (how maneuvers are chosen, conditions against damage reduction…).\n'
  + 'const MMR_RULE_NOTES = ' + JSON.stringify(notes) + ';\n'
  + '\n// What a later book says about an earlier book\'s character, by profile id.\n'
  + 'const MMR_PROFILE_NOTES = ' + JSON.stringify(profileNotes) + ';\n'
  + '\n// What a later book changes about a printed power, by power name.\n'
  + 'const MMR_POWER_NOTES = ' + JSON.stringify(powerNotes) + ';\n'
  + emit('MMR_ITEMS', items, '\n// Iconic items and battle suits, as the books print them. value is the printed Power Value;\n'
    + '// items.js recomputes it, and MMR_ITEM_VALUE_DISAGREES lists where the two differ. cheaper names a\n'
    + '// character the book says pays less; wearer is the abilities a named owner has in a battle suit.')
  + '\n// Where a book\'s printed Power Value is not what its own arithmetic gives. The book\'s number is kept.\n'
  + 'const MMR_ITEM_VALUE_DISAGREES = ' + JSON.stringify(itemValues) + ';\n'
  + '\n// Getting Schooled: the ten boxes between one rank and the next.\n'
  + 'const MMR_SCHOOLING = ' + JSON.stringify(schooling) + ';\n';
fs.writeFileSync(path.join(outDir, 'rules.js'), file, 'utf8');
// The verdicts stay beside the book, not in the pack.
fs.writeFileSync(path.join(bookDir, 'bullpen-verdicts.json'), JSON.stringify(checks, null, 1), 'utf8');
console.log('wrote rules.js: ' + JSON.stringify({ origins: Object.keys(origins).length, maneuvers: Object.keys(maneuvers).length,
  conditions: Object.keys(conditions).length, gear: Object.keys(gear).length, vehicles: Object.keys(vehicles).length, sections: Object.keys(sections).length, items: Object.keys(items).length }));
itemValues.forEach(v => console.log('  item value: ' + v));
report.forEach(r => console.log('  ' + r));
const bp = t => Object.keys(t).filter(n => t[n].source === 'bullpen');
console.log('  still the Bullpen\'s alone: origins ' + bp(origins).length + ', maneuvers ' + bp(maneuvers).length + ', conditions ' + bp(conditions).length
  + ', gear ' + bp(gear).length + ', vehicles ' + bp(vehicles).length);
console.log('  ' + checks.length + ' Bullpen verdicts (' + bookDir + '/bullpen-verdicts.json)');
