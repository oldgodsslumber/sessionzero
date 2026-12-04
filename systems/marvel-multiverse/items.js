// systems/marvel-multiverse/items.js — iconic items and battle suits you can build. PLAN.md M8.
//
// An item used to be something you looked at: the profile's box, drawn read-only even on
// a hero you own. The Avengers Expansion gives items a price (the Power Value) and rules
// for owning, borrowing and losing them, and the owner's call (2026-12-04) is that a copy
// is yours to change: "the official roster selection is about picking a character and then
// making it your own." So a book item on your copy is edited in place, like everything else
// on the sheet, and the book's catalogue (MMR_ITEMS, rules.js) is where a new one starts.
//
// Three layers, kept apart on purpose:
//   - the arithmetic (pure, tested): picks per power line, Power Value, what an owner pays,
//     and what a strict reading of the rules would flag. It never refuses anything.
//   - the writers: every edit lands on the item where it lives (the base sheet, or the
//     loadout that added it), found by the item's own id, never by its position.
//   - the drawing is in sheet.js, beside the rest of the sheet.

// ─── restrictions: five kinds (Avengers p. 104) ──────────────────────────────
const MMR_OBVIOUS = ['Awkward', 'Flashy', 'Large', 'Loud', 'Menacing'];
const MMR_UNATTACHED = ['Carried', 'Driven', 'Worn'];
// What the add box offers. A restriction is free text, as the books print them, so these
// are starting points; the prefixes are what lets the kind be read back off the words.
const MMR_RESTRICTION_SUGGEST = MMR_UNATTACHED.concat(MMR_OBVIOUS, [
  'Requires: Logic 2 or more', 'Requires: Shield 1 power', 'Requires: the Mutant origin',
  'Can only be used by the worthy',
  'Use: Home universe only', 'Use: Once an hour', 'Use: Three times a day', 'Use: Unliving targets only',
  'Use: Extradimensional creatures only', 'Use: Challenging Ego check (an intelligent item that may refuse)',
  'Does no actual damage', 'Paired Item', 'Sacrifice',
  'Challenging: Bloodthirsty trait', 'Challenging: Berserker trait', 'Challenging: Weakness',
]);
function mmrRestrictionKind(name) {
  const s = String(name || '').trim(), l = s.toLowerCase();
  if (!s) return '';
  if (MMR_OBVIOUS.some(n => n.toLowerCase() === l)) return 'Obvious';
  if (MMR_UNATTACHED.some(n => n.toLowerCase() === l)) return 'Unattached';
  if (/^challenging\b/.test(l) || /\b(anathema|berserker|bloodthirsty|breathe different|weakness)\b/.test(l)) return 'Challenging';
  if (/^use:/.test(l)) return 'Use';
  if (/^(requires|access)\b|^can only be used by|\bonly usable by\b|\busable only by\b|characters only$|-only$/.test(l)) return 'Access';
  return 'Use';
}
// Whether the kind above was read off the words or is the fallback guess. The books print
// plenty of Use restrictions without a "Use:" prefix ("Does no actual damage"), so a guess
// is only worth a word when it is not one of those.
function mmrRestrictionGuessed(name) {
  const l = String(name || '').trim().toLowerCase();
  if (!l || /^use:/.test(l)) return false;
  if (MMR_RESTRICTION_SUGGEST.some(x => x.toLowerCase() === l)) return false;
  if (mmrRestrictionKind(name) !== 'Use') return false;
  const known = typeof MMR_ITEMS !== 'undefined' && Object.keys(MMR_ITEMS).some(k => (MMR_ITEMS[k].restrictions || []).some(r => String(r).toLowerCase() === l));
  return !known;
}

// ─── the arithmetic ──────────────────────────────────────────────────────────
// A power line's name without its particulars: "Elemental Protection 2 (Energy) (20 points
// to shatter)" is Elemental Protection 2, "Weapon: Range: Reach…" is Weapon.
function mmrItemLineBase(line) {
  let s = String(line || '').split(':')[0].trim(), t;
  do { t = s; s = s.replace(/\s*[([][^()[\]]*[)\]]\s*$/, '').trim(); } while (s !== t);
  return s;
}
// Picks a line costs. A numbered power costs its number, because owning Mighty 4 is owning
// Mighty 1 to 3 as well: that is the only reading under which Mjolnir comes to its printed
// 22, and the Crimson Gem, Angel's wings and 80 other items agree. An item built into
// another ("Iconic Item: Energy Whips (Power Value: 1)") costs its own value.
function mmrItemPowerPicks(line) {
  const s = String(line || '').trim();
  if (!s) return 0;
  const m = /^Iconic Item:.*Power Value:?\s*(\d+)/i.exec(s);
  if (m) return +m[1];
  const t = /\s(\d+)$/.exec(mmrItemLineBase(s));
  return t ? Math.max(1, +t[1]) : 1;
}
// Power Value = the powers' picks minus one per restriction, never below 1 (Avengers p. 102).
function mmrItemValue(it) {
  const picks = ((it && it.powers) || []).reduce((n, p) => n + mmrItemPowerPicks(p), 0);
  const restrictions = ((it && it.restrictions) || []).filter(r => String(r).trim()).length;
  return { picks: picks, restrictions: restrictions, value: Math.max(1, picks - restrictions) };
}
// The book's printed number, as a number: profiles print "22 (2 for Thor, since…)".
function mmrItemPrinted(it) {
  const m = /-?\d+/.exec(String(it && it.value !== undefined && it.value !== null ? it.value : ''));
  return m ? +m[0] : null;
}

// The powers a sheet holds, by rule name, at their highest tier: what an owner already has
// does not have to be paid for twice (Thor pays 2 for Mjolnir, not 22).
function mmrHeldTiers(sheet) {
  const out = {};
  ((sheet && sheet.powers) || []).forEach(x => {
    const n = (x && x.name) || x;
    if (/^Iconic (Item|Weapon)\b/i.test(String(n))) return;
    const r = (typeof mmrPowerRule === 'function') ? mmrPowerRule(n) : { name: mmrItemLineBase(n), rule: null };
    const key = (r && r.rule ? r.name : mmrItemLineBase(n));
    const t = mmrTierOf(key);
    out[t.base.toLowerCase()] = Math.max(out[t.base.toLowerCase()] || 0, t.n || 1);
  });
  return out;
}
// What owning this costs THIS sheet: the Power Value less the picks of powers it already
// holds, never below 1. A numbered power held at a lower tier saves its tiers only.
function mmrItemOwnerCost(it, sheet) {
  const v = mmrItemValue(it);
  const held = mmrHeldTiers(sheet);
  let saved = 0;
  const already = [];
  ((it && it.powers) || []).forEach(line => {
    if (/^(Weapon|Iconic Item)\b/i.test(String(line))) return;
    const r = (typeof mmrItemPowerRule === 'function') ? mmrItemPowerRule(line) : { name: mmrItemLineBase(line) };
    const t = mmrTierOf(r && r.rule ? r.name : mmrItemLineBase(line));
    const have = held[t.base.toLowerCase()];
    if (!have) return;
    const s = Math.min(have, t.n || 1);
    saved += s;
    already.push(t.n ? t.base + ' ' + Math.min(have, t.n) : t.base);
  });
  return { value: v.value, saved: saved, cost: Math.max(1, v.picks - v.restrictions - saved), already: already };
}

// ─── the Weapon line ─────────────────────────────────────────────────────────
// The books print it three ways ("Range: Reach/10, Melee/Agility Damage Multiplier Bonus:
// +1/+1." in the Avengers Expansion, "Range: 10; Agility Damage Multiplier: ×0" in Secret
// Wars). Read into four fields and written back the Avengers way.
function mmrWeaponParse(line) {
  const s = String(line || '').trim();
  const m = /^Weapon:\s*Range:\s*(.+?)\s*[,;]\s*(?:(Melee\/Agility|Melee|Agility)\s+)?Damage\s+Multiplier(?:\s+Bonus)?:?\s*([+×x-]?\s*\d+)(?:\s*\/\s*([+×x-]?\s*\d+))?\s*\.?\s*$/i.exec(s);
  if (!m) return null;
  const parts = m[1].split('/').map(x => x.trim()).filter(Boolean);
  const isReach = x => /^reach\b/i.test(x);
  const reach = parts.filter(isReach)[0] || '';
  const range = parts.filter(x => !isReach(x))[0] || '';
  // Three items print no ability ("Range: 5 spaces, Damage Multiplier Bonus: +1."): a reach
  // is Melee, a range is Agility, both is both.
  const a = (m[2] || (reach && range ? 'Melee/Agility' : range ? 'Agility' : 'Melee')).toLowerCase();
  const b1 = m[3].replace(/\s+/g, ''), b2 = m[4] ? m[4].replace(/\s+/g, '') : '';
  const sign = v => (/^[+×x-]/.test(v) ? v : '+' + v);
  return {
    reach: reach, range: range,
    melee: a.indexOf('melee') >= 0 ? sign(b1) : '',
    agility: a === 'agility' ? sign(b1) : a === 'melee/agility' ? sign(b2 || b1) : '',
  };
}
function mmrWeaponText(w) {
  const range = [w.reach, w.range].map(x => String(x || '').trim()).filter(Boolean).join('/') || 'Reach';
  const mel = String(w.melee || '').trim(), agi = String(w.agility || '').trim();
  const which = mel && agi ? 'Melee/Agility' : agi ? 'Agility' : 'Melee';
  const bonus = mel && agi ? (mel === agi ? mel : mel + '/' + agi) : (mel || agi || '+1');
  return 'Weapon: Range: ' + range + ', ' + which + ' Damage Multiplier Bonus: ' + bonus + '.';
}
function mmrItemWeaponLine(it) {
  return ((it && it.powers) || []).filter(p => /^Weapon\b/i.test(String(p)))[0] || '';
}

// ─── the catalogue ───────────────────────────────────────────────────────────
function mmrItemCatalog() { return typeof MMR_ITEMS === 'undefined' ? {} : MMR_ITEMS; }
function mmrCatalogItem(name) {
  const C = mmrItemCatalog(), n = String(name || '').trim();
  if (C[n]) return Object.assign({ name: n }, C[n]);
  const l = n.toLowerCase().replace(/^the\s+/, '');
  const k = Object.keys(C).filter(x => x.toLowerCase().replace(/^the\s+/, '') === l)[0];
  return k ? Object.assign({ name: k }, C[k]) : null;
}
function mmrItemId() { return (typeof uid === 'function') ? uid('it') : ('it_' + Math.random().toString(36).slice(2)); }
// A copy a sheet can own: no `undefined` anywhere (Firebase), the printed value kept as the
// book's number, and where it came from kept as provenance.
// `owner` is the sheet it goes to. The book's `note` is about one character ("With the Core
// Rulebook's Magneto, swap…"), so it only comes along when that is who gets the item.
function mmrItemNoteFits(note, owner) {
  const who = String(owner ? ((typeof sysCharName === 'function' ? sysCharName(owner) : '') || owner.name || '') : '').toLowerCase();
  const words = who.split(/[^a-z0-9-]+/).filter(w => w.length > 2 && !/^(the|man|woman|girl|boy)$/.test(w));
  const n = String(note || '').toLowerCase();
  return words.some(w => new RegExp('\\b' + w.replace(/[-]/g, '\\-') + '\\b').test(n));
}
function mmrItemCopy(src, owner) {
  const it = {
    id: mmrItemId(), name: String(src.name || 'New item'), kind: src.kind === 'Battle Suit' ? 'Battle Suit' : 'Iconic Item',
    origin: String(src.origin || ''), powers: (src.powers || []).slice(), restrictions: (src.restrictions || []).slice(),
    value: String(src.value === undefined || src.value === null ? '' : src.value), held: src.held === 'borrowed' ? 'borrowed' : 'owned',
  };
  if (src.tags && src.tags.length) it.tags = src.tags.slice();
  if (src.traits && src.traits.length) it.traits = src.traits.slice();
  const note = [src.about, mmrItemNoteFits(src.note, owner) ? src.note : ''].filter(Boolean).join(' ');
  if (note) it.note = note;
  if (src.book) { it.book = src.book; it.page = src.page || 0; }
  return it;
}
function mmrBlankItem() {
  return { id: mmrItemId(), name: 'New item', kind: 'Iconic Item', origin: '', powers: [], restrictions: [], value: '', held: 'owned' };
}

// ─── the old Iconic Weapon power, matched to a book item ─────────────────────
// The core, X-Men and Spider-Verse profiles print "Iconic Weapon: Mjolnir [+1 Melee…]". The
// Avengers Expansion replaces the power with Iconic Item and prints the item. The switch is
// offered, never made for the player.
const MMR_WEAPON_ALIAS = {
  'element gun': "Star-Lord's Element Gun", 'electrified vibranium claws': "Black Panther's Claws",
  'all-black the necrosword': 'All-Black', 'the soulsword': "Magik's Soulsword", 'soulsword': "Magik's Soulsword",
  'techno-organic wings': "Angel's Techno-Organic Wings", 'scell': "Nemesis' Scell",
  'psychic sword': "Betsy Braddock's Psychic Sword", 'displacement field daggers': "Blink's Displacement-Field Daggers",
  'charged cards': "Gambit's Charged Cards", 'adamantium nails': 'Adamantium Claws', "iron man's gloves": "Night Nurse's Gauntlet",
  'sin-eating shotgun': "Sin-Eater's Sin-Eating Shotgun", 'pumpkin scepter': "Queen Goblin's Pumpkin Scepter",
  'ocktoid tentacles': "Doctor Octopus' Ocktoid Tentacles", 'assorted bomberangs': "Boomerang's Boomerangs",
};
function mmrIconicWeaponMatch(powerName) {
  const m = /^Iconic Weapon:\s*(.+)$/i.exec(String(powerName || '').trim());
  if (!m) return null;
  const said = m[1].replace(/\s*[([.].*$/, '').trim().toLowerCase();
  if (MMR_WEAPON_ALIAS[said]) return mmrCatalogItem(MMR_WEAPON_ALIAS[said]);
  // "Daredevil's Billy Club", "Captain America's shield": the catalogue's own name, any case.
  return mmrCatalogItem(said);
}

// ─── origin and reliance: what owning brings ─────────────────────────────────
function mmrItemReliance(origin) {
  const o = String(origin || '');
  if (/^(Magic|Mythic)\b/i.test(o)) return 'Magic Item Reliance';
  if (/^High[- ]Tech\b/i.test(o)) return 'Tech Reliance';
  return '';
}
// Owning gives the item's origin. A second origin needs Extraordinary Origin, except Special
// Training, and except where the owner already has the item's origin or a specific version
// of it (High Tech: Battle Suit covers High Tech).
function mmrItemOriginNeed(it, sheet) {
  const io = String((it && it.origin) || '').trim().replace(/^High-Tech/, 'High Tech');
  if (!io || /^special training$/i.test(io)) return { needs: false, origin: io };
  const mine = (typeof mmrOriginParts === 'function' ? mmrOriginParts(sheet && sheet.origin) : []).map(s => s.toLowerCase());
  const l = io.toLowerCase();
  const covered = mine.some(o => o === l || o.indexOf(l + ':') === 0);
  if (covered) return { needs: false, origin: io };
  const eo = ((sheet && sheet.traits) || []).some(t => /^extraordinary origin\b/i.test(String(t)));
  return { needs: !eo, origin: io, adds: true };
}

// ─── what a strict reading would flag ────────────────────────────────────────
// Reports, never refuses: the books' own items break these (Ebony Blade has two Access
// restrictions in all but name), and a Narrator approves every new item anyway.
function mmrItemChecks(it, sheet) {
  const out = [];
  if (!it) return out;
  const say = t => out.push(t);
  // Printed against computed is NOT a finding: a profile's box often lists only the powers
  // its character does not already have (All-Father Thor's Mjolnir prints five lines and
  // "22"), so the builder shows the live number beside the printed one instead.
  const rs = (it.restrictions || []).filter(r => String(r).trim());
  if (rs.length > 3) say(rs.length + ' restrictions: the book allows three at most.');
  const byKind = {};
  rs.forEach(r => { const k = mmrRestrictionKind(r); byKind[k] = (byKind[k] || 0) + 1; });
  Object.keys(byKind).filter(k => k !== 'Obvious' && byKind[k] > 1).forEach(k => say(byKind[k] + ' ' + k + ' restrictions: only Obvious may be taken more than once.'));
  if (it.kind === 'Battle Suit' && !rs.some(r => /^worn$/i.test(r))) say('Every battle suit carries the Worn restriction.');
  rs.filter(mmrRestrictionGuessed).forEach(r => say('"' + r + '" is not a restriction the books name; it is counted as a Use restriction.'));
  if (String(it.value === undefined || it.value === null ? '' : it.value).trim() && mmrItemPrinted(it) === null) say('The printed Power Value "' + it.value + '" has no number in it, so the sheet shows the worked-out one.');
  if (!String(it.name || '').trim()) say('It has no name.');
  if (!sheet) return out;
  if (it.lost) return out;
  if ((it.held || 'owned') === 'owned') {
    const o = mmrItemOriginNeed(it, sheet);
    if (o.needs) say('Owning it gives the ' + o.origin + ' origin, which needs the Extraordinary Origin trait beside ' + (sheet.origin || 'the one this sheet has') + '.');
    const rel = mmrItemReliance(it.origin);
    const traits = (sheet.traits || []).map(t => String(t).toLowerCase());
    if (rel && traits.indexOf(rel.toLowerCase()) < 0) say(rel + ' comes with owning it, free and outside the trait count.');
    if (it.kind === 'Battle Suit') {
      if (!/battle suit/i.test(String(sheet.origin || ''))) say('Owning a battle suit takes the High Tech: Battle Suit origin, which brings one suit without a power pick.');
    } else {
      if (!mmrItemHasPower(sheet, it.name)) say('An owner takes the Iconic Item power for it ("Iconic Item: ' + it.name + '").');
      const c = mmrItemOwnerCost(it, sheet);
      const r = Number(sheet.rank) || 0;
      // Only the hard line: the book's own pregens rarely add up to Rank × 4 exactly (traded
      // picks, Getting Schooled), so "needs a rank" would flag most of them.
      const picks = mmrSheetPicks(sheet);
      if (r && picks > 24) say('With it (' + c.cost + ' pick' + (c.cost === 1 ? '' : 's') + ' to this owner) the sheet comes to about ' + picks + ' power picks, past what Rank 6 allows (24): the book makes such a character a Narrator character.');
    }
  } else {
    const focus = Number(sheet.focus);
    const costly = (it.powers || []).map(p => ({ p: p, r: (typeof mmrItemPowerRule === 'function') ? mmrItemPowerRule(p) : null }))
      .filter(x => x.r && x.r.rule && x.r.rule.cost && /focus/i.test(x.r.rule.cost));
    costly.forEach(x => {
      const n = (/(\d+)/.exec(x.r.rule.cost) || [])[1];
      if (n && !isNaN(focus) && +n > focus) say('Borrowed: ' + x.r.name + ' costs ' + x.r.rule.cost + ', more than this sheet\'s Focus.');
    });
    if (costly.length && !out.some(t => /^Borrowed/.test(t))) say('Borrowed: the borrower pays Focus costs normally (' + costly.map(x => x.r.name).join(', ') + ').');
  }
  return out;
}
// Picks the sheet's own powers and its owned items come to, roughly: numbered powers at their
// tier, the Iconic Item lines at what their item costs this sheet.
function mmrSheetPicks(sheet) {
  let n = 0;
  ((sheet && sheet.powers) || []).forEach(x => {
    const name = String((x && x.name) || x);
    if (/^Iconic (Item|Weapon)\b/i.test(name)) return;
    n += mmrItemPowerPicks(name);
  });
  ((sheet && sheet.items) || []).forEach(it => {
    if (it.lost || (it.held || 'owned') !== 'owned' || it.kind === 'Battle Suit') return;
    n += mmrItemOwnerCost(it, sheet).cost;
  });
  return n;
}
// The powers an item grants while it is in hand: owned or borrowed, and not lost.
function mmrItemGrants(sheet) {
  const out = [];
  ((sheet && sheet.items) || []).forEach(it => {
    if (it.lost) return;
    (it.powers || []).forEach(p => { if (!/^(Weapon|Iconic Item)\b/i.test(String(p))) out.push(p); });
  });
  return out;
}

// ─── the writers ─────────────────────────────────────────────────────────────
// Items need ids before anything can edit them: the book's boxes have none, and finding an
// item by its position is how an edit lands on the wrong one after a removal.
function mmrItemEnsureIds(ch) {
  const base = (typeof mmrOwnSheet === 'function') ? mmrOwnSheet(ch) : null;
  if (!base) return false;
  let changed = false;
  const fix = list => (list || []).forEach(it => { if (it && !it.id) { it.id = mmrItemId(); changed = true; } });
  fix(base.items);
  mmrLoadouts(ch).forEach(l => fix(l.add && l.add.items));
  return changed;
}
// Where an item lives: the base sheet, or the loadout that added it (a battle suit worn as a
// loadout). An edit goes to the item itself, wherever that is.
function mmrItemFind(ch, id) {
  const base = mmrOwnSheet(ch);
  if (!base || !id) return null;
  const inBase = (base.items || []).filter(it => it.id === id)[0];
  if (inBase) return { it: inBase, list: base.items, lo: null };
  const los = mmrLoadouts(ch);
  for (let i = 0; i < los.length; i++) {
    const l = (los[i].add && los[i].add.items) || [];
    const it = l.filter(x => x.id === id)[0];
    if (it) return { it: it, list: l, lo: los[i] };
  }
  return null;
}
function mmrItemTouch(repaint) {
  save();
  if (repaint) renderHero();
}
// The Iconic Item power that owning an item takes, kept in step with the item's name.
function mmrItemPowerLine(name) { return 'Iconic Item: ' + String(name || '').trim(); }
// A power line names an item loosely in three of the books' own profiles: "Iconic Item: Ball
// & Chain" for Absorbing Man's Ball & Chain, "The Bloodaxe" for Bloodaxe (New), "Captain America
// (Earth-9907)'s Shield". Brackets and a leading "the" never count, and one side may drop the
// owner's name. Only one side: "Captain America's Shield" is not "U.S.Agent's Shield".
function mmrItemNameKey(n) {
  let s = String(n || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s*\([^()]*\)/g, '').replace(/\s+/g, ' ').trim();
  return s.replace(/^the /, '');
}
function mmrItemNamesMatch(a, b) {
  const x = mmrItemNameKey(a), y = mmrItemNameKey(b);
  if (!x || !y) return false;
  const bare = s => s.replace(/^.*?'s? /, '');
  return x === y || x === bare(y) || bare(x) === y;
}
function mmrItemPowerFor(base, name) {
  return (base.powers || []).filter(x => {
    const m = /^Iconic Item:\s*(.*)$/i.exec(String((x && x.name) || x));
    return m && !/Power Value/i.test(m[1]) && mmrItemNamesMatch(m[1], name);
  })[0] || null;
}
function mmrItemHasPower(base, name) { return !!mmrItemPowerFor(base, name); }
// Every item on the sheet, base and loadouts, that takes the Iconic Item power.
function mmrItemTakers(ch) {
  const base = mmrOwnSheet(ch);
  const all = ((base && base.items) || []).slice();
  mmrLoadouts(ch).forEach(l => (((l.add && l.add.items) || [])).forEach(it => all.push(it)));
  return all.filter(it => it && (it.held || 'owned') === 'owned' && it.kind !== 'Battle Suit');
}
// An item lets go of its power line only when no other item still answers to that name:
// two Tormods share one line, and removing one keeps it.
function mmrItemReleasePower(ch, name, self) {
  const base = mmrOwnSheet(ch);
  if (!base || !String(name || '').trim()) return;
  if (mmrItemTakers(ch).some(it => it !== self && mmrItemNamesMatch(it.name, name))) return;
  const line = mmrItemPowerFor(base, name);
  if (line) base.powers.splice(base.powers.indexOf(line), 1);
}
// A rename, keystroke by keystroke. The line moves with the item (keeping its power set)
// unless another item still needs the old name, or the new name already has a line.
const _mmrItemLastName = {};
function mmrItemSyncPower(ch, it, oldName, newName) {
  const base = mmrOwnSheet(ch);
  if (!base) return;
  // An emptied box keeps the line under the last real name, so the next letter finds it.
  if (!String(oldName || '').trim() && _mmrItemLastName[it.id]) oldName = _mmrItemLastName[it.id];
  if (!String(newName || '').trim()) { _mmrItemLastName[it.id] = oldName; return; }
  delete _mmrItemLastName[it.id];
  const shared = mmrItemTakers(ch).some(x => x !== it && mmrItemNamesMatch(x.name, oldName));
  const old = shared ? null : mmrItemPowerFor(base, oldName);
  const there = mmrItemPowerFor(base, newName);
  if (old && there && old !== there) base.powers.splice(base.powers.indexOf(old), 1);
  else if (old && !there) old.name = mmrItemPowerLine(newName);
  else if (!there) mmrItemAddPower(base, newName);
}
function mmrItemAddPower(base, name) {
  if (!String(name || '').trim() || mmrItemHasPower(base, name)) return;
  const r = (typeof mmrPowerRule === 'function') ? mmrPowerRule('Iconic Item') : null;
  base.powers = base.powers || [];
  base.powers.push({ set: (r && r.rule && r.rule.set) ? mmrSetLabel(r.rule.set) : 'Standard', name: mmrItemPowerLine(name) });
}

// Add a book item by name, or a blank one. An owned iconic item brings its Iconic Item power
// with it; a battle suit does not (its origin pays for it).
function mmrItemAdd(name) {
  const ch = S && S.char;
  const base = mmrOwnSheet(ch);
  if (!base) return;
  const n = String(name === undefined || name === null ? '' : name).trim();
  let it;
  if (n) {
    const src = mmrCatalogItem(n);
    it = src ? mmrItemCopy(src, ch) : Object.assign(mmrBlankItem(), { name: n });
  } else it = mmrBlankItem();
  base.items = base.items || [];
  base.items.push(it);
  if (it.held === 'owned' && it.kind !== 'Battle Suit') mmrItemAddPower(base, it.name);
  mmrItemTouch(true);
}
function mmrItemAddFrom() {
  const el = document.getElementById('mmr-add-item');
  mmrItemAdd(el ? el.value : '');
}
function mmrItemRemove(id) {
  const ch = S && S.char;
  const f = mmrItemFind(ch, id);
  if (!f) return;
  if (!confirm('Remove "' + (f.it.name || 'this item') + '" from this sheet?')) return;
  f.list.splice(f.list.indexOf(f.it), 1);
  if ((f.it.held || 'owned') === 'owned' && f.it.kind !== 'Battle Suit') mmrItemReleasePower(ch, f.it.name, f.it);
  // A suit worn as a loadout was the loadout's reason to exist: offer to take it too.
  if (f.lo && f.it.kind === 'Battle Suit' && !(f.lo.add.items || []).length
      && confirm('Delete the loadout "' + (f.lo.name || 'Unnamed') + '" as well? Without the suit it still sets your rank and numbers.')) {
    const before = mmrEffective(ch);
    ch.loadouts = mmrLoadouts(ch).filter(l => l !== f.lo);
    if (ch.activeLoadout === f.lo.id) ch.activeLoadout = 'base';
    mmrCarryPools(ch, before, mmrEffective(ch));
  }
  mmrItemTouch(true);
}
// A text field: writes, saves, and draws nothing, so the caret stays where it is.
function mmrItemSet(id, field, value) {
  const ch = S && S.char;
  const f = mmrItemFind(ch, id);
  if (!f) return;
  const v = String(value === undefined || value === null ? '' : value);
  if (field === 'name') {
    const was = f.it.name;
    f.it.name = v;
    if ((f.it.held || 'owned') === 'owned' && f.it.kind !== 'Battle Suit') mmrItemSyncPower(ch, f.it, was, v);
  } else if (['origin', 'value', 'note'].indexOf(field) >= 0) {
    f.it[field] = v;
  } else return;
  mmrItemTouch(false);
}
// Kind, owned/borrowed and lost change what the card says, so they repaint (they are
// selects and checkboxes, not keystrokes).
function mmrItemSetKind(id, kind) {
  const ch = S && S.char;
  const f = mmrItemFind(ch, id);
  if (!f) return;
  const was = f.it.kind;
  f.it.kind = kind === 'Battle Suit' ? 'Battle Suit' : 'Iconic Item';
  if (was !== f.it.kind && (f.it.held || 'owned') === 'owned') {
    if (f.it.kind === 'Battle Suit') mmrItemReleasePower(ch, f.it.name, f.it);
    else mmrItemAddPower(mmrOwnSheet(ch), f.it.name);
  }
  mmrItemTouch(true);
}
function mmrItemSetHeld(id, held) {
  const ch = S && S.char;
  const f = mmrItemFind(ch, id);
  if (!f) return;
  const was = f.it.held || 'owned';
  f.it.held = held === 'borrowed' ? 'borrowed' : 'owned';
  if (was !== f.it.held && f.it.kind !== 'Battle Suit') {
    if (f.it.held === 'owned') mmrItemAddPower(mmrOwnSheet(ch), f.it.name); else mmrItemReleasePower(ch, f.it.name, f.it);
  }
  mmrItemTouch(true);
}
// Losing an item for good (Avengers p. 103): its powers go, and the powers whose
// prerequisites they met stop working. The report says which; nothing is deleted, so
// getting it back is unticking the box.
function mmrItemSetLost(id, lost) {
  const f = mmrItemFind(S && S.char, id);
  if (!f) return;
  if (lost) f.it.lost = true; else delete f.it.lost;
  mmrItemTouch(true);
}
const MMR_ITEM_LISTS = ['powers', 'restrictions', 'tags', 'traits'];
function mmrItemListAdd(id, list, value) {
  const f = mmrItemFind(S && S.char, id);
  const v = String(value === undefined || value === null ? '' : value).trim();
  if (!f || !v || MMR_ITEM_LISTS.indexOf(list) < 0) return;
  f.it[list] = f.it[list] || [];
  if (f.it[list].some(x => String(x).toLowerCase() === v.toLowerCase())) return;
  f.it[list].push(v);
  mmrItemTouch(true);
}
function mmrItemListAddFrom(id, list) {
  const el = document.getElementById('mmr-add-' + list + '-' + id);
  if (el && el.value.trim()) mmrItemListAdd(id, list, el.value);
}
function mmrItemListRemove(id, list, value) {
  const f = mmrItemFind(S && S.char, id);
  if (!f || MMR_ITEM_LISTS.indexOf(list) < 0) return;
  const i = (f.it[list] || []).indexOf(value);
  if (i < 0) return;
  f.it[list].splice(i, 1);
  if (!f.it[list].length && list !== 'powers' && list !== 'restrictions') delete f.it[list];
  mmrItemTouch(true);
}
// The Weapon line as four fields. Its pick count does not move (a Weapon is one pick however
// it reads), so a keystroke here writes and draws nothing.
// The four boxes are read together, as they stand: parsing the half-typed line back ("+",
// "Reach 2" read as a range) is how one box used to wipe the others.
function mmrItemWeaponSet(id, key, value) {
  const f = mmrItemFind(S && S.char, id);
  if (!f) return;
  const line = mmrItemWeaponLine(f.it);
  if (['reach', 'range', 'melee', 'agility'].indexOf(key) < 0) return;
  const w = mmrWeaponParse(line) || { reach: 'Reach', range: '', melee: '+1', agility: '' };
  ['reach', 'range', 'melee', 'agility'].forEach(k => {
    const el = typeof document !== 'undefined' && document.getElementById('mmr-w-' + k + '-' + id);
    if (el) w[k] = String(el.value).trim();
  });
  w[key] = String(value === undefined || value === null ? '' : value).trim();
  // A melee reach is always a Reach, a range never is: say so, so it reads back the same.
  if (w.reach && !/^reach\b/i.test(w.reach)) w.reach = 'Reach ' + w.reach.replace(/^\+?/, '+');
  if (/^reach\b/i.test(w.range)) w.range = '';
  const keep = v => /\d/.test(v);
  if (w.melee && !keep(w.melee)) w.melee = (mmrWeaponParse(line) || {}).melee || '';
  if (w.agility && !keep(w.agility)) w.agility = (mmrWeaponParse(line) || {}).agility || '';
  const next = mmrWeaponText(w);
  const i = f.it.powers.indexOf(line);
  if (i >= 0) f.it.powers[i] = next; else f.it.powers.push(next);
  mmrItemTouch(false);
}
function mmrItemWeaponAdd(id) {
  const f = mmrItemFind(S && S.char, id);
  if (!f || mmrItemWeaponLine(f.it)) return;
  f.it.powers.push(mmrWeaponText({ reach: 'Reach', range: '', melee: '+1', agility: '' }));
  mmrItemTouch(true);
}
// The item's own Power Value written over the printed one, for a player who has changed it.
function mmrItemUseComputed(id) {
  const f = mmrItemFind(S && S.char, id);
  if (!f) return;
  f.it.value = String(mmrItemValue(f.it).value);
  mmrItemTouch(true);
}
function mmrItemTakePower(id) {
  const ch = S && S.char;
  const f = mmrItemFind(ch, id);
  if (!f || !String(f.it.name || '').trim()) return;
  mmrItemAddPower(mmrOwnSheet(ch), f.it.name);
  mmrItemTouch(true);
}

// Iconic Weapon → Iconic Item: the old power line goes, the Iconic Item power and the book's
// item come in. Only ever by the player's hand.
function mmrItemSwitchWeapon(powerName) {
  const ch = S && S.char;
  const base = mmrOwnSheet(ch);
  const src = mmrIconicWeaponMatch(powerName);
  if (!base || !src) return;
  const at = (base.powers || []).filter(x => x && x.name === powerName)[0];
  base.powers = (base.powers || []).filter(x => !(x && x.name === powerName));
  const it = mmrItemCopy(src, ch);
  it.held = 'owned';
  base.items = base.items || [];
  if (!base.items.some(x => String(x.name).toLowerCase() === it.name.toLowerCase())) base.items.push(it);
  if (it.kind !== 'Battle Suit') {
    mmrItemAddPower(base, it.name);
    if (at && at.set) base.powers.filter(x => x.name === mmrItemPowerLine(it.name)).forEach(x => { x.set = at.set; });
  }
  mmrItemTouch(true);
}

// A battle suit on the base sheet, worn as a loadout instead: the suit moves into a new
// loadout's `add.items`, so taking it off takes it away. Where the book prints what its owner's
// abilities become in it (Tony Stark's suits) and this is that owner, those come along as the
// loadout's `set` — rank, the six scores with Defense and Check moved by the same amount, and
// the damage lines — plus the traits the book gives him in it.
function mmrItemToLoadout(id) {
  const ch = S && S.char;
  const base = mmrOwnSheet(ch);
  const f = mmrItemFind(ch, id);
  if (!base || !f || f.lo) return;
  const it = f.it;
  base.items.splice(base.items.indexOf(it), 1);
  const lo = mmrSuitLoadout(ch, base, it);
  ch.loadouts = ch.loadouts || [];
  ch.loadouts.push(lo);
  const before = mmrEffective(ch);
  ch.activeLoadout = lo.id;
  mmrCarryPools(ch, before, mmrEffective(ch));
  mmrItemTouch(true);
}
// The loadout a suit makes, for any character (the one on screen, or one being built from
// the book): nothing is pushed, activated or saved here.
function mmrSuitLoadout(ch, base, it) {
  const lo = mmrBlankLoadout(it.name);
  lo.note = 'Battle suit' + (it.book ? ' (' + (MMR_BOOKS[it.book] ? MMR_BOOKS[it.book].short : it.book) + ' p. ' + it.page + ')' : '');
  lo.add.items = [it];
  const src = mmrCatalogItem(it.name);
  const w = src && src.wearer;
  if (w && ch && ch.profile && w.profile === mmrWardrobeOwner(ch)) mmrSuitSet(base, lo, w);
  // The reliance its origin brings: Magic Item Reliance for Doom's armour, Tech for Tony's.
  const rel = (it.held || 'owned') === 'owned' ? (mmrItemReliance(it.origin) || (it.origin ? '' : 'Tech Reliance')) : '';
  if (rel && !(base.traits || []).some(t => String(t).toLowerCase() === rel.toLowerCase())) lo.add.traits.push(rel);
  return lo;
}
// The suits the book prints numbers for a character wearing (Avengers pp. 116–118: "add any
// of them to the Tony Stark profile to produce that version of Iron Man"). His profile on
// p. 242 is Tony out of the armour and prints no item box, so these are his wardrobe.
function mmrProfileSuits(profileId) {
  if (!profileId || typeof MMR_ITEMS === 'undefined') return [];
  return Object.keys(MMR_ITEMS).filter(n => MMR_ITEMS[n].wearer && MMR_ITEMS[n].wearer.profile === profileId)
    .sort((a, b) => (MMR_ITEMS[a].wearer.rank - MMR_ITEMS[b].wearer.rank) || a.localeCompare(b))
    .map(n => mmrCatalogItem(n));
}
// A new copy of that character comes with every suit as a loadout of its own and is out
// of armour (the book's profile), so putting one on is one tap on the loadout bar.
function mmrGiveWardrobe(ch) {
  const base = ch && ch.sheet;
  if (!base) return;
  const suits = mmrProfileSuits(mmrWardrobeOwner(ch));
  if (!suits.length) return;
  ch.loadouts = ch.loadouts || [];
  suits.forEach(src => {
    if (ch.loadouts.some(l => ((l.add && l.add.items) || []).some(x => x && x.name === src.name))) return;
    const it = mmrItemCopy(src, ch);
    it.held = 'owned';
    ch.loadouts.push(mmrSuitLoadout(ch, base, it));
  });
  ch.activeLoadout = 'base';
}
// The suit a profile is printed wearing: the Core Rulebook's Iron Man (p. 189) is Tony in
// the Standard Armor, the Avengers Expansion's Hulkbuster and Mysterium cards likewise. Null
// for everyone else.
let _mmrInSuit = null;
function mmrInSuitOf(profileId) {
  if (!profileId || typeof MMR_ITEMS === 'undefined') return null;
  if (!_mmrInSuit) {
    _mmrInSuit = {};
    Object.keys(MMR_ITEMS).forEach(k => { const w = MMR_ITEMS[k].wearer; if (w && w.asProfile) _mmrInSuit[w.asProfile] = k; });
  }
  const n = _mmrInSuit[profileId];
  return n ? mmrCatalogItem(n) : null;
}
// The person a copy is, out of any armour: Tony Stark for every Iron Man card.
function mmrSuitOwnerOf(profileId) {
  const s = mmrInSuitOf(profileId);
  return s ? s.wearer.profile : profileId;
}
// Whose suits a copy wears: Tony's, for a split Core Iron Man; its own profile otherwise.
function mmrWardrobeOwner(ch) {
  return ch && ch.suitSplit ? mmrSuitOwnerOf(ch.profile) : (ch && ch.profile);
}
// The Core Rulebook's Iron Man printed his armour's powers as his own, so the suit, once added,
// showed them twice, and without it he had them bare. Split it the way the Avengers Expansion
// does: the base sheet becomes the man out of the armour (the out-of-suit card's numbers, the
// in-suit card's own powers, traits and tags taken off), the suit a loadout carrying the
// in-suit card's numbers, and the rest of his wardrobe beside it. What the player changed
// stays: a number moves only where it still reads as printed. Runs once (ch.suitSplit).
function mmrSplitInSuit(ch) {
  const base = ch && ch.sheet;
  if (!base || ch.suitSplit) return false;
  const suit = mmrInSuitOf(ch.profile);
  const asP = suit && typeof mmrProfile === 'function' ? mmrProfile(ch.profile) : null;
  const outP = suit && typeof mmrProfile === 'function' ? mmrProfile(suit.wearer.profile) : null;
  if (!asP || !outP) return false;
  // Only a card that folded the suit's powers into its own list needs it. The Avengers
  // Expansion's Hulkbuster and Mysterium cards print the suit in an item box already, and
  // stay as printed.
  const pkey = p => String((p && p.set) || '') + '|' + String((p && p.name) || p);
  const outPowers = (outP.powers || []).map(pkey);
  const suitPowers = (asP.powers || []).map(pkey).filter(k => outPowers.indexOf(k) < 0);
  if (!suitPowers.length) return false;
  ch.suitSplit = true;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const out = mmrSheetFromProfile(outP);
  ['rank', 'karma', 'health', 'healthDR', 'focus', 'focusDR', 'init', 'initEdge', 'speeds', 'damage'].forEach(f => {
    if (out[f] !== undefined && same(base[f], asP[f])) base[f] = out[f];
  });
  MMR_ABILITY_ORDER.forEach(([k]) => {
    const a = (base.abilities || {})[k], was = asP.abilities[k], to = out.abilities && out.abilities[k];
    if (a && was && to && a.score === was.score && a.def === was.def && a.check === was.check) base.abilities[k] = to;
  });
  base.powers =(base.powers || []).filter(p => suitPowers.indexOf(pkey(p)) < 0);
  ['traits', 'tags'].forEach(f => {
    const lc = s => String(s).toLowerCase();
    const keep = (outP[f] || []).map(lc);
    const drop = (asP[f] || []).map(lc).filter(t => keep.indexOf(t) < 0);
    base[f] = (base[f] || []).filter(t => drop.indexOf(lc(t)) < 0);
  });
  if (ch.blocks && ch.blocks.abilities) MMR_ABILITY_ORDER.forEach(([k]) => { if (base.abilities[k]) ch.blocks.abilities[k] = base.abilities[k].score; });
  // The suit itself: already in a loadout (its numbers set afresh), worn on the base sheet
  // (moved into one), or not yet held (a new loadout from the book).
  ch.loadouts = ch.loadouts || [];
  const holds = l => ((l.add && l.add.items) || []).some(x => x && x.name === suit.name);
  let lo = ch.loadouts.filter(holds)[0];
  const worn = (base.items || []).filter(x => x && x.name === suit.name)[0];
  if (lo) {
    const it = lo.add.items.filter(x => x && x.name === suit.name)[0];
    const fresh = mmrSuitLoadout(ch, base, it);
    lo.set = fresh.set;
    fresh.add.traits.forEach(t => { if (lo.add.traits.indexOf(t) < 0) lo.add.traits.push(t); });
    lo.note = fresh.note;
  } else {
    let it = worn;
    if (it) base.items.splice(base.items.indexOf(it), 1);
    else { it = mmrItemCopy(suit, ch); it.held = 'owned'; }
    lo = mmrSuitLoadout(ch, base, it);
    ch.loadouts.push(lo);
    ch.activeLoadout = lo.id;   // the card was him in it, so that is how the copy opens
  }
  const on = ch.activeLoadout;
  mmrGiveWardrobe(ch);
  ch.activeLoadout = on;
  return true;
}
// Where the book also prints him IN the suit as a full profile (the Core Rulebook's Iron Man
// is the Standard Armor; the Avengers Expansion prints Hulkbuster and Mysterium), the
// loadout takes that profile's numbers, Defense, Check, damage and speeds included. Otherwise
// it derives them: Defense and Check move with the score, each damage multiplier moves with
// rank (plus the suit's Mighty on Melee and Accuracy on Agility), and Health and Focus follow
// the formulas. Speeds are left for the player, because the book prints no rule for them.
function mmrSuitSet(base, lo, w) {
  const asP = w.asProfile && typeof mmrProfile === 'function' ? mmrProfile(w.asProfile) : null;
  lo.set.rank = w.rank;
  lo.set.abilities = {};
  lo.set.damage = {};
  if (asP) {
    MMR_ABILITY_ORDER.forEach(([k]) => {
      const a = (base.abilities || {})[k], b = asP.abilities[k];
      if (a && b && (a.score !== b.score || a.def !== b.def || a.check !== b.check)) lo.set.abilities[k] = { score: b.score, def: b.def, check: b.check };
    });
    Object.keys(asP.damage || {}).forEach(k => { lo.set.damage[k] = { mult: asP.damage[k].mult, ability: asP.damage[k].ability }; });
    ['health', 'healthDR', 'focus', 'focusDR', 'init', 'initEdge', 'karma'].forEach(f => { if (asP[f] !== undefined && asP[f] !== base[f]) lo.set[f] = asP[f]; });
    if (JSON.stringify(asP.speeds || {}) !== JSON.stringify(base.speeds || {})) lo.set.speeds = JSON.parse(JSON.stringify(asP.speeds || {}));
    (asP.traits || []).forEach(t => { if (!(base.traits || []).some(x => x.toLowerCase() === t.toLowerCase())) lo.add.traits.push(t); });
    lo.note += ' — numbers from ' + asP.name + ' (' + mmrBook(asP).short + ' p. ' + asP.page + ')';
    return;
  }
  const dRank = w.rank - (Number(base.rank) || 0);
  const suit = mmrCatalogItem(lo.name) || { powers: [] };
  const tierIn = (list, word) => (list || []).reduce((n, x) => {
    const t = mmrTierOf(mmrItemLineBase((x && x.name) || x));
    return t.base.toLowerCase() === word ? Math.max(n, t.n) : n;
  }, 0);
  const gain = word => Math.max(0, tierIn(suit.powers, word) - tierIn(base.powers, word));
  const score = {};
  MMR_ABILITY_ORDER.forEach(([k]) => {
    const a = (base.abilities || {})[k];
    const to = w.abilities[k];
    score[k] = to === undefined ? (a ? a.score : 0) : to;
    if (!a || to === undefined || to === a.score) return;
    const d = to - a.score;
    lo.set.abilities[k] = { score: to, def: a.def + d, check: a.check + d };
  });
  Object.keys(base.damage || {}).forEach(k => {
    const was = base.damage[k];
    const extra = k === 'melee' ? gain('mighty') : k === 'agility' ? gain('accuracy') : 0;
    lo.set.damage[k] = { mult: was.mult + dRank + extra, ability: score[k] };
  });
  const br = (base.traits || []).concat(w.traits || []).some(t => /^battle ready$/i.test(t));
  lo.set.health = Math.max(10, score.resilience * 30);
  lo.set.focus = Math.max(10, score.vigilance * 30) + (br ? 30 : 0);
  // Initiative is Vigilance; Karma is rank (the Heroic tag) and moves with it; Sturdy N is
  // Health Damage Reduction −N (Core p. 79), so the suit's extra Sturdy tiers come off it.
  const bv = (base.abilities || {}).vigilance;
  if (bv && score.vigilance !== bv.score) lo.set.init = (Number(base.init) || 0) + (score.vigilance - bv.score);
  if (dRank && base.karma !== undefined) lo.set.karma = Math.max(0, (Number(base.karma) || 0) + dRank);
  const sturdy = gain('sturdy');
  if (sturdy) lo.set.healthDR = (Number(base.healthDR) || 0) - sturdy;
  (w.traits || []).forEach(t => { if (!(base.traits || []).some(x => x.toLowerCase() === t.toLowerCase())) lo.add.traits.push(t); });
  lo.note += ' — speeds unchanged: set them while wearing it';
}
// A suit from the book straight into a new loadout, for Tony's wardrobe.
function mmrItemWearFromCatalog(name) {
  const ch = S && S.char;
  const base = mmrOwnSheet(ch);
  const src = mmrCatalogItem(name);
  if (!base || !src) return;
  const it = mmrItemCopy(src, ch);
  base.items = base.items || [];
  base.items.push(it);
  mmrItemToLoadout(it.id);
}

// The book's catalogue is read-only, like the profiles: a copy is what a sheet gets.
if (typeof MMR_ITEMS !== 'undefined' && typeof mmrDeepFreeze === 'function') mmrDeepFreeze(MMR_ITEMS);
