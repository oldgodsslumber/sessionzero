// systems/marvel-multiverse/sheet.js — the character, read rather than looked up.
//
// The pack's first sheet listed power names and nothing else, which is as much as the
// official sheets give you: you read "Spider-Sense", and then you go and find the book.
// powers.js and traits.js carry what each one DOES, and everything here is about
// getting that text in front of a reader:
//
//   - a power is a card: its name, the chips that matter in play (action, duration,
//     cost, range), and then the rule.
//   - the cards sit in COLUMNS whose width is a measure, not a page width. A rule set
//     across 1,100px of desktop is a row you read by dragging a finger along the
//     monitor. Columns rather than a grid, too: a grid lines the cards up in rows, so
//     one long power leaves a hole beside every short one next to it.
//   - traits and tags are the same idea at a smaller size, because a tag is a line and
//     a power is a paragraph.
//
// The same renderer draws three of them — the hero sheet, an open card in the Official
// tab, and a copy on the table — so no piece may assume the room it is given.
//
// Two of those three are read-only: the book's row never changes under anybody (own.js
// freezes it) and a table's copy is a synced roster row the shell's own builder edits.
// The hero sheet is the one that is YOURS, and `opts.edit` is what turns its numbers
// into fields. What it reads is never ch.sheet directly — always mmrEffective(ch), so
// the armor you have on is the character you see.

// ─── finding the rule for a printed name ─────────────────────────────────────
// Chapter 8 prints a power with its own particulars attached — "Animal Communication
// (Bugs)", "Elemental Protection 3 (30 points to shatter)", "Iconic Weapon: Mjolnir
// [+1 Melee and Agility damage multiplier...]" — so the name on a profile is a rule
// name plus a note, and a bare index lookup finds nothing. Peel the note off, keep it,
// and show both.
function mmrRuleFor(table, raw) {
  const name = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!name) return null;
  const tries = [];
  const push = (key, note) => {
    const k = String(key || '').trim().replace(/[([]+$/, '').trim();
    if (k) tries.push({ key: k, note: String(note || '').trim() });
  };
  push(name, '');
  // Trailing bracket groups, outermost last, so "Surprising Power (2) (Grand Illusion,
  // Mirror Images)" loses both and keeps both.
  let n = name, notes = [];
  for (let i = 0; i < 4; i++) {
    const m = /^(.*?)\s*[([]\s*([^()[\]]*?)\s*[)\]]?\s*$/.exec(n);
    if (!m || !m[1] || m[1] === n) break;
    n = m[1].trim();
    if (m[2]) notes.unshift(m[2]);
    push(n, notes.join('; '));
  }
  // Then a colon off whatever is left of each candidate: "Connections: Military" is the
  // trait Connections, and the book has no entry under the longer name.
  // And bracket groups off what the colon leaves: "Surprising Power (2): Elemental Barrage,
  // Supernova" (the Spider-Verse book's way of printing it) is Surprising Power.
  tries.slice().forEach(t => {
    const i = t.key.indexOf(':');
    if (i <= 0) return;
    let k = t.key.slice(0, i).trim(), note = [t.key.slice(i + 1).trim(), t.note].filter(Boolean).join(' — ');
    push(k, note);
    for (let j = 0; j < 4; j++) {
      const m = /^(.*?)\s*[([]\s*([^()[\]]*?)\s*[)\]]\s*$/.exec(k);
      if (!m || !m[1] || m[1] === k) break;
      k = m[1].trim();
      note = [m[2], note].filter(Boolean).join(' — ');
      push(k, note);
    }
  });
  // A numbered power the book prints unnumbered (it prints "Mighty"; the current rules
  // call it Mighty 1).
  push(name.replace(/\s*\d+$/, ''), '');
  // Last, whatever comes before the first bracket, for a note with brackets inside it:
  // "Brain Drain (limited to targets with Elemental Control [Energy] powers)".
  const b = /^([^([]+?)\s*[([](.*?)[)\]]?\s*$/.exec(name);
  if (b) push(b[1], b[2]);
  for (let i = 0; i < tries.length; i++) {
    const t = tries[i];
    if (table && table[t.key]) return { name: t.key, note: t.note, rule: mmrRuleVariant(table[t.key]) };
  }
  // Nothing printed under that name (the scan's Doctor Strange had a Prescription Pad tag the
  // book never defined; the corrected printing dropped it). Show the name with no rule under it.
  return { name: name, note: '', rule: null };
}
// A later book's change to a printed power (rules.js MMR_POWER_NOTES: the Spider-Verse's
// webbing TN, the Avengers' thrown-shield timing) goes under the power's own words.
function mmrPowerRule(name) {
  const r = mmrRuleFor(MMR_POWER_RULES, name);
  const N = typeof MMR_POWER_NOTES === 'undefined' ? null : MMR_POWER_NOTES;
  const notes = r.rule && N && N[r.name];
  if (!notes || !notes.length) return r;
  const label = b => (MMR_BOOKS[b] ? MMR_BOOKS[b].short : b);
  const more = notes.map(n => n.title + ' (' + label(n.book) + ' p. ' + n.page + '): ' + n.text).join('\n\n');
  return Object.assign({}, r, { rule: Object.assign({}, r.rule, { effect: (r.rule.effect ? r.rule.effect + '\n\n' : '') + more }) });
}
function mmrTraitRule(name) { return mmrRuleFor(MMR_TRAIT_RULES, name); }
function mmrTagRule(name) { return mmrRuleFor(MMR_TAG_RULES, name); }
// Iconic items (the Avengers Expansion). An item grants ordinary powers and its own kind
// (Stackable, Uru, Weapon); its restrictions have rows only for the Obvious ones.
function mmrItemRule(name) { return mmrRuleFor(typeof MMR_ITEM_RULES === 'undefined' ? null : MMR_ITEM_RULES, name); }
function mmrItemPowerRule(name) {
  const r = mmrPowerRule(name);
  return r && r.rule ? r : mmrItemRule(name);
}
// Origins (rules.js). A profile prints one or several — "High Tech: Cybernetics, Mutant",
// "Mutant; Monstrous: Mummudrai", "Special Training. High Tech: Cybernetics" — and Secret
// Wars prints its Rank X origins without the "Rank X:" the rules give them.
function mmrOriginParts(text) {
  return String(text || '').split(/\s*[,;]\s*|\.\s+/).map(s => s.trim().replace(/^High-Tech\b/, 'High Tech'))
    .filter(s => s && !/^none$/i.test(s));
}
function mmrOriginEffect(o) {
  const list = (k, l) => (o[k] && o[k].length) ? l + ': ' + o[k].map(n => {
    const note = (o.traitNotes && o.traitNotes[n]) || (o.powerNotes && o.powerNotes[n]);
    return note ? n + ' (' + note + ')' : n;
  }).join(', ') + '.' : '';
  return [o.text || '',
    [list('tags', 'Tags'), list('traits', 'Traits'), list('powers', 'Powers'),
      list('narrativePowers', 'Narrative powers'), list('narrativeLimitations', 'Narrative limitations'),
      list('suggestedTags', 'Suggested tags'), list('occupations', 'Suggested occupation'),
      o.minRank ? 'Minimum Rank ' + o.minRank + '.' : '', o.rankXOnly ? 'Rank X only.' : '',
      o.limitation ? 'Limitation: ' + o.limitation : ''].filter(Boolean).join(' '),
    o.examples ? 'Examples: ' + o.examples + '.' : ''].filter(Boolean).join('\n\n');
}
// What a later book says about this character (rules.js MMR_PROFILE_NOTES): the X-Men
// Expansion gives Magneto his anti-telepathy helmet. A table's copy finds them by profile.
function mmrProfileNotes(id) {
  return (id && typeof MMR_PROFILE_NOTES !== 'undefined' && MMR_PROFILE_NOTES[id]) || [];
}
function mmrProfileNotesHTML(id) {
  return mmrProfileNotes(id).map(x => '<div class="mmr-def"><div class="mmr-def-h">'
    + `<span class="mmr-def-n">${esc(x.title)}</span>${mmrPage(x.page, x.book)}</div>`
    + `<div class="mmr-eff">${esc(x.text)}</div></div>`).join('');
}
function mmrOriginRule(name) {
  const T = typeof MMR_ORIGINS === 'undefined' ? null : MMR_ORIGINS;
  let r = mmrRuleFor(T, name);
  if (T && !r.rule && T['Rank X: ' + name]) r = mmrRuleFor(T, 'Rank X: ' + name);
  if (!r.rule) return r;
  return { name: r.name, note: r.note, rule: { effect: mmrOriginEffect(r.rule), page: r.rule.page, book: r.rule.book } };
}
// Rank X's narrative limitations (Secret Wars): Cosmic Hunger, Limited Omnipotence.
function mmrLimitationRule(name) { return mmrRuleFor(typeof MMR_LIMITATION_RULES === 'undefined' ? null : MMR_LIMITATION_RULES, name); }
function mmrItemsTitle(items) {
  const kinds = [...new Set(items.map(i => i.kind))];
  return kinds.join(' & ') + (kinds.length === 1 && items.length > 1 ? 's' : '');
}
// Each item as the profile prints it: its name, kind and Power Value, then what it grants,
// each with its rule, then its restrictions (and the tags or traits it brings, if any).
// `opts.sheet` is the character holding it (owned or borrowed, what it costs them), and
// `opts.edit` with an item id turns the box into the builder (items.js has the writers).
function mmrItemsHTML(items, opts) {
  opts = opts || {};
  return (items || []).map(it => (opts.edit && it.id ? mmrItemEditHTML(it, opts) : mmrItemReadHTML(it, opts))).join('');
}
function mmrItemValueLine(it, sheet) {
  const v = typeof mmrItemValue === 'function' ? mmrItemValue(it) : null;
  const printed = typeof mmrItemPrinted === 'function' ? mmrItemPrinted(it) : null;
  let t = 'Power Value ' + String(it.value === undefined || it.value === null || it.value === '' ? (v ? v.value : '') : it.value);
  if (v && printed === null) t = 'Power Value ' + v.value;
  if (sheet && v && !it.lost && (it.held || 'owned') === 'owned' && it.kind !== 'Battle Suit') {
    const c = mmrItemOwnerCost(it, sheet);
    if (c.saved) t += ' · costs this ' + lex('hero').toLowerCase() + ' ' + c.cost + ' (already has ' + c.already.join(', ') + ')';
  }
  return t;
}
function mmrItemReadHTML(it, opts) {
  const sheet = opts.sheet || null, ch = opts.ch || null;
  let h = `<div class="mmr-set mmr-item${it.lost ? ' is-lost' : ''}"><div class="mmr-set-h"><span class="mmr-set-n">${esc(String(it.name || '').trim() || '(unnamed item)')}</span>`
    + `<span class="mmr-chip">${esc(it.kind)}</span>`
    + (sheet && it.held === 'borrowed' ? '<span class="mmr-chip">Borrowed</span>' : '')
    + (it.lost ? '<span class="mmr-chip is-warn">Lost</span>' : '')
    + (it.book && it.page ? mmrPage(it.page, it.book) : '')
    + `</div>`;
  h += `<div class="mmr-pow-note">${esc(mmrItemValueLine(it, sheet))}${it.origin ? ' · Origin: ' + esc(it.origin) : ''}</div>`;
  if (it.lost) h += `<div class="mmr-hint">Lost: its powers are gone until it is back. Check the rules for any powers whose prerequisites it was meeting.</div>`;
  // Not `.map(mmrPowerCardHTML)`: the index would arrive as the edit flag.
  h += `<div class="mmr-pow-grid">${(it.powers || []).map(n => mmrPowerCardHTML(n, false, mmrItemPowerRule)).join('')}</div>`;
  const sub = t => `<div class="label" style="margin:8px 0 4px">${esc(t)}</div>`;
  if (it.restrictions && it.restrictions.length) h += sub('Restrictions') + mmrLabelListHTML(it.restrictions, mmrItemRule);
  if (it.traits && it.traits.length) h += sub('Traits') + mmrLabelListHTML(it.traits, mmrTraitRule);
  if (it.tags && it.tags.length) h += sub('Tags') + mmrLabelListHTML(it.tags, mmrTagRule);
  if (it.note) h += `<div class="mmr-eff mmr-sub"><span class="mmr-kv-k">Note</span>${esc(it.note)}</div>`;
  h += mmrSuitActsHTML(it, ch);
  return h + '</div>';
}
// The builder. Typing writes and draws nothing (the caret stays); adding or removing a
// power or restriction repaints, because the Power Value moves.
function mmrItemEditHTML(it, opts) {
  const sheet = opts.sheet || null, ch = opts.ch || null;
  const id = esc(it.id);
  const tin = (field, value, ph, cls) => `<input class="mmr-in${cls ? ' ' + cls : ''}" value="${esc(String(value === undefined || value === null ? '' : value))}"`
    + (ph ? ` placeholder="${esc(ph)}"` : '') + ` data-i="${id}" oninput="mmrItemSet(this.dataset.i,'${field}',this.value)">`;
  const sel = (fn, cur, opts2) => `<select class="mmr-in" style="width:auto" data-i="${id}" onchange="${fn}(this.dataset.i,this.value)">`
    + opts2.map(o => `<option value="${esc(o[0])}"${cur === o[0] ? ' selected' : ''}>${esc(o[1])}</option>`).join('') + '</select>';
  const chip = (list, v, label) => `<span class="mmr-chip mmr-item-chip">${esc(label || v)}`
    + `<button class="mmr-x" data-i="${id}" data-n="${esc(v)}" onclick="mmrItemListRemove(this.dataset.i,'${list}',this.dataset.n)" title="Remove ${esc(v)}">✕</button></span>`;
  const addRow = (list, dl, ph) => `<div class="mmr-add"><input id="mmr-add-${list}-${id}" list="${dl}" placeholder="${esc(ph)}"`
    + ` data-i="${id}" onkeydown="if(event.key==='Enter'){event.preventDefault();mmrItemListAddFrom(this.dataset.i,'${list}')}">`
    + `<button class="btn btn-gold btn-xs" data-i="${id}" onclick="mmrItemListAddFrom(this.dataset.i,'${list}')">Add</button></div>`;
  const sub = t => `<div class="label" style="margin:10px 0 4px">${esc(t)}</div>`;
  const v = mmrItemValue(it);
  let h = `<div class="mmr-set mmr-item is-edit${it.lost ? ' is-lost' : ''}">`;
  h += `<div class="mmr-item-row">${tin('name', it.name, 'Name', 'mmr-item-name')}`
    + sel('mmrItemSetKind', it.kind, [['Iconic Item', 'Iconic item'], ['Battle Suit', 'Battle suit']])
    + sel('mmrItemSetHeld', it.held || 'owned', [['owned', 'Owned'], ['borrowed', 'Borrowed']])
    + `<label class="mmr-chk"><input type="checkbox"${it.lost ? ' checked' : ''} data-i="${id}" onchange="mmrItemSetLost(this.dataset.i,this.checked)"> Lost</label>`
    + `<button class="btn btn-secondary btn-xs" data-i="${id}" onclick="mmrItemRemove(this.dataset.i)" title="Remove this item from the sheet">Remove</button></div>`;
  h += `<div class="mmr-fgrid"><div class="mmr-f"><label>Origin</label>${tin('origin', it.origin, 'High Tech, Magic, Mythic: Asgardian…').replace('<input ', '<input list="mmr-dl-origins" ')}</div>`
    + `<div class="mmr-f"><label>Printed Power Value</label>${tin('value', it.value, String(v.value))}</div></div>`;
  // The live number: what the powers and restrictions come to, and what this owner pays.
  let live = `<b>Power Value ${v.value}</b> — ${v.picks} pick${v.picks === 1 ? '' : 's'} of powers, less ${v.restrictions} restriction${v.restrictions === 1 ? '' : 's'}`;
  if (sheet && (it.held || 'owned') === 'owned' && it.kind !== 'Battle Suit') {
    const c = mmrItemOwnerCost(it, sheet);
    live += ` · costs this ${esc(lex('hero').toLowerCase())} <b>${c.cost}</b>` + (c.saved ? ` (already has ${esc(c.already.join(', '))})` : '');
  }
  if (mmrItemPrinted(it) !== v.value && !it.book) live += ` <button class="btn btn-secondary btn-xs" data-i="${id}" onclick="mmrItemUseComputed(this.dataset.i)">Use ${v.value}</button>`;
  else if (mmrItemPrinted(it) !== null && mmrItemPrinted(it) !== v.value) live += ` <span class="mmr-hint">The book prints ${esc(String(mmrItemPrinted(it)))}: its box can leave out powers the character already has.</span>`;
  h += `<div class="mmr-item-live">${live}</div>`;
  const weapon = mmrItemWeaponLine(it);
  const others = (it.powers || []).filter(p => p !== weapon);
  h += sub('Powers') + `<div class="mmr-item-chips">${others.map(p => chip('powers', p, p + (mmrItemPowerPicks(p) > 1 ? ' · ' + mmrItemPowerPicks(p) : ''))).join('') || '<span class="mmr-hint">None yet.</span>'}</div>`
    + addRow('powers', 'mmr-dl-itempowers', 'Add a power or an item power (Uru, Summonable, Stackable…)');
  const w = weapon ? mmrWeaponParse(weapon) : null;
  if (w) {
    const wf = (k, label, ph) => `<div class="mmr-f"><label>${label}</label><input class="mmr-in" id="mmr-w-${k}-${id}" value="${esc(w[k])}" placeholder="${esc(ph)}"`
      + ` data-i="${id}" oninput="mmrItemWeaponSet(this.dataset.i,'${k}',this.value)"></div>`;
    h += sub('Weapon') + `<div class="mmr-fgrid">${wf('reach', 'Melee range', 'Reach, Reach +1')}${wf('range', 'Thrown / ranged', '10, Unlimited')}`
      + `${wf('melee', 'Melee multiplier', '+1')}${wf('agility', 'Agility multiplier', '+1')}</div>`
      + `<div class="mmr-item-chips">${chip('powers', weapon, 'Remove the weapon')}</div>`;
  } else if (weapon) {
    h += sub('Weapon') + `<div class="mmr-item-chips">${chip('powers', weapon)}</div>`;
  } else {
    h += `<div class="mmr-add"><button class="btn btn-secondary btn-xs" data-i="${id}" onclick="mmrItemWeaponAdd(this.dataset.i)">+ It is a weapon</button></div>`;
  }
  h += sub('Restrictions') + `<div class="mmr-item-chips">${(it.restrictions || []).map(r => chip('restrictions', r, r + ' · ' + mmrRestrictionKind(r))).join('') || '<span class="mmr-hint">None.</span>'}</div>`
    + addRow('restrictions', 'mmr-dl-restrictions', 'Carried, Worn, Flashy, Requires: Logic 2 or more…');
  h += sub('Tags and traits it gives') + `<div class="mmr-item-chips">${(it.tags || []).map(t => chip('tags', t, t + ' · tag')).join('')}${(it.traits || []).map(t => chip('traits', t, t + ' · trait')).join('')}</div>`
    + addRow('tags', 'mmr-dl-tags', 'Add a tag') + addRow('traits', 'mmr-dl-traits', 'Add a trait');
  h += `<div class="mmr-f"><label>Note</label><textarea class="mmr-in" rows="2" data-i="${id}" oninput="mmrItemSet(this.dataset.i,'note',this.value)">${esc(it.note || '')}</textarea></div>`;
  const checks = mmrItemChecks(it, sheet);
  if (sheet && it.kind !== 'Battle Suit' && (it.held || 'owned') === 'owned' && !it.lost && String(it.name || '').trim() && !mmrItemHasPower(sheet, it.name)) {
    h += `<div class="mmr-add"><button class="btn btn-secondary btn-xs" data-i="${id}" onclick="mmrItemTakePower(this.dataset.i)">Add the Iconic Item power</button></div>`;
  }
  if (checks.length) h += `<ul class="mmr-delta mmr-item-checks">${checks.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
  h += mmrSuitActsHTML(it, ch);
  return h + '</div>';
}
// A suit's own buttons, on its card. On the base sheet: make it a loadout. In a loadout:
// Take off when it is the one on, Put on when it is not — the switch lives where the suit is,
// not only in the Loadouts card at the foot of the page.
function mmrSuitActsHTML(it, ch) {
  if (!ch || !it || !it.id || it.kind !== 'Battle Suit') return '';
  const f = mmrItemFind(ch, it.id);
  if (!f) return '';
  if (!f.lo) return `<div class="mmr-add"><button class="btn btn-secondary btn-xs" data-i="${esc(it.id)}" onclick="mmrItemToLoadout(this.dataset.i)"`
    + ` title="Move the suit into a loadout of its own, so putting it on and taking it off is one switch">Wear as a loadout</button></div>`;
  return (ch.activeLoadout || 'base') === f.lo.id
    ? `<div class="mmr-add"><button class="btn btn-secondary btn-xs" onclick="mmrLoadoutActivate('base')" title="Back to the base sheet">Take off</button></div>`
    : `<div class="mmr-add"><button class="btn btn-gold btn-xs" data-n="${esc(f.lo.id)}" onclick="mmrLoadoutActivate(this.dataset.n)">Put on</button></div>`;
}
// The suits in loadouts that are not on: one line each, so the wardrobe is on the sheet and
// not only on the loadout bar. Their full cards show while they are worn.
function mmrStowedSuits(ch) {
  if (!ch) return [];
  const active = ch.activeLoadout || 'base';
  const out = [];
  mmrLoadouts(ch).forEach(l => {
    if (l.id === active) return;
    ((l.add && l.add.items) || []).forEach(it => { if (it && it.kind === 'Battle Suit') out.push({ it: it, lo: l }); });
  });
  return out;
}
function mmrStowedSuitsHTML(ch) {
  return mmrStowedSuits(ch).map(x => `<div class="mmr-set mmr-item is-stowed"><div class="mmr-set-h">`
    + `<span class="mmr-set-n">${esc(x.it.name || '(unnamed item)')}</span><span class="mmr-chip">Battle Suit</span>`
    + `<span class="mmr-chip">Not worn</span>` + (x.it.book && x.it.page ? mmrPage(x.it.page, x.it.book) : '')
    + `<button class="btn btn-gold btn-xs" style="margin-left:auto" data-n="${esc(x.lo.id)}" onclick="mmrLoadoutActivate(this.dataset.n)">Put on</button>`
    + `</div></div>`).join('');
}
// The book's suits for a character, as the Official tab shows them: each with what its
// wearer becomes in it.
function mmrWearerHTML(it) {
  const w = it && it.wearer;
  if (!w) return '';
  return `<div class="mmr-hint">In it, ${esc(w.who)} is Rank ${w.rank}: `
    + MMR_ABILITY_ORDER.map(([k, n]) => n + ' ' + w.abilities[k]).join(', ')
    + ((w.traits || []).length ? '; traits ' + esc(w.traits.join(', ')) : '') + '.</div>';
}
function mmrProfileSuitsHTML(id) {
  const suits = typeof mmrProfileSuits === 'function' ? mmrProfileSuits(id) : [];
  if (!suits.length) return '';
  return `<div class="mmr-hint">The book prints this profile out of the armour, and the suits apart, `
    + `to be added to it (${esc(mmrBook(suits[0]).short)} pp. 116–118). Play as ${esc(lex('hero'))} and each is a loadout: one tap to suit up, one to take it off.</div>`
    + suits.map(it => mmrItemReadHTML(it, {}).replace(/<\/div>$/, mmrWearerHTML(it) + '</div>')).join('');
}
// An older copy, made before the suits came with the profile, is offered them.
function mmrWardrobeMissing(ch) {
  if (!ch || typeof mmrProfileSuits !== 'function') return [];
  const have = n => mmrLoadouts(ch).some(l => ((l.add && l.add.items) || []).some(x => x && x.name === n))
    || ((ch.sheet && ch.sheet.items) || []).some(x => x && x.name === n);
  return mmrProfileSuits(mmrWardrobeOwner(ch)).filter(it => !have(it.name));
}
function mmrWardrobeAdd() {
  const ch = S && S.char;
  if (!ch || !mmrOwnSheet(ch)) return;
  const on = ch.activeLoadout || 'base';
  mmrGiveWardrobe(ch);
  ch.activeLoadout = on;
  save();
  renderHero();
}
// The Items card on a sheet you own: the items, the old Iconic Weapon lines the Avengers
// Expansion turns into items (offered, never switched for you), and the add box.
function mmrItemsCardHTML(p, ch, ed) {
  let h = '';
  if (ed && ch) {
    (p.powers || []).forEach(x => {
      const src = mmrIconicWeaponMatch(x.name);
      if (!src) return;
      h += `<div class="mmr-hint mmr-item-switch">The Avengers Expansion turns <b>${esc(x.name.replace(/\s*[[(].*$/, ''))}</b> into an iconic item: `
        + `<b>${esc(src.name)}</b>, Power Value ${esc(String(src.value))} (${esc(mmrBook(src).short)} p. ${esc(String(src.page))}). `
        + `<button class="btn btn-secondary btn-xs" data-n="${esc(x.name)}" onclick="mmrItemSwitchWeapon(this.dataset.n)">Switch to the item</button></div>`;
    });
  }
  h += mmrItemsHTML(p.items, { edit: ed && !!ch, sheet: ch ? p : null, ch: ch });
  h += mmrStowedSuitsHTML(ch);
  if (ed && ch) {
    h += `<div class="mmr-add"><input id="mmr-add-item" list="mmr-dl-items" placeholder="Add an item from the books, or name a new one…"`
      + ` onkeydown="if(event.key==='Enter'){event.preventDefault();mmrItemAddFrom()}">`
      + `<button class="btn btn-gold btn-xs" onclick="mmrItemAddFrom()">Add</button>`
      + `<button class="btn btn-secondary btn-xs" onclick="mmrItemAdd('')">Blank item</button></div>`;
  }
  return h;
}

// The set as Chapter 8 prints it above the power list, which the OCR read in its own
// spellings: MARTIALARTS, SUPER-STRENGTHS, "MAGIC (SORCERY SET)".
function mmrSetLabel(raw) {
  let s = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!s) return 'Powers';
  if (typeof MMR_SET_FIX !== 'undefined' && MMR_SET_FIX[s]) s = MMR_SET_FIX[s];
  return s.replace(/\s*Sets?\)$/i, ')');
}

// ─── whether the rules text is on show ───────────────────────────────────────
// A class on <html>, not a re-render: the same page draws the hero sheet and the 128
// official cards, and the switch has to reach both without either losing its place.
// The button's label comes from CSS for the same reason.
function mmrRulesKey() { return (typeof storeKey === 'function') ? storeKey('mmr_rules') : 'mmr_rules'; }
function mmrRulesShown() {
  try { return localStorage.getItem(mmrRulesKey()) !== 'off'; } catch (e) { return true; }
}
function mmrApplyRulesPref() {
  document.documentElement.classList.toggle('mmr-no-rules', !mmrRulesShown());
}
function mmrToggleRules() {
  const next = mmrRulesShown() ? 'off' : 'on';
  try { localStorage.setItem(mmrRulesKey(), next); } catch (e) { /* a private window still gets the toggle */ }
  mmrApplyRulesPref();
}
function mmrRulesBtnHTML() {
  return '<button class="btn btn-secondary btn-xs mmr-rules-btn" onclick="mmrToggleRules()"'
    + ' title="Show or hide the rules text under every power, trait and tag"></button>';
}

// ─── editing: fields that do not repaint themselves ─────────────────────────
// Every one of these writes and saves and draws nothing. A handler that re-rendered its
// own input would take the caret out of the box mid-word, which is what the shell's
// `focus` suite exists to catch. Only a STRUCTURAL change — a power added, a loadout
// switched — repaints, and those are buttons, not keystrokes.
//
// A name goes into a handler through data-n and `this.dataset.n`, never inlined into the
// JS string: esc() leaves the apostrophe alone, and "Devil's Luck" would end the
// argument early.
function mmrIn(field, value, num, title) {
  return `<input class="mmr-in"${num ? ' type="number"' : ''}`
    + ` value="${esc(String(value === undefined || value === null ? '' : value))}"`
    + (title ? ` title="${esc(title)}"` : '')
    + ` oninput="mmrOwnSet('${field}',this.value)">`;
}
function mmrField(label, field, value, num, title) {
  return `<div class="mmr-f"><label>${esc(label)}</label>${mmrIn(field, value, num, title)}</div>`;
}
function mmrRmBtn(kind, name) {
  return `<button class="btn btn-secondary btn-xs mmr-rm" data-n="${esc(name)}"`
    + ` onclick="mmrOwnRemove('${kind}',this.dataset.n)" title="Remove ${esc(name)}">✕</button>`;
}
// One datalist per catalogue, so adding is a search of the book rather than typing a
// name from memory — but still a free text box, because a name the book does not have
// is allowed and simply shows no rule under it.
function mmrDataList(id, names) {
  return `<datalist id="${id}">` + names.map(n => `<option value="${esc(n)}"></option>`).join('') + '</datalist>';
}
function mmrAddRowHTML(kind, listId, what) {
  return `<div class="mmr-add"><input id="mmr-add-${kind}" list="${listId}" placeholder="Add a ${esc(what)}…"`
    + ` onkeydown="if(event.key==='Enter'){event.preventDefault();mmrAddFrom('${kind}')}">`
    + `<button class="btn btn-gold btn-xs" onclick="mmrAddFrom('${kind}')">Add</button></div>`;
}
function mmrAddFrom(kind) {
  const el = document.getElementById('mmr-add-' + kind);
  if (!el || !el.value.trim()) return;
  mmrOwnAdd(kind, el.value.trim());   // repaints, so the box goes with it
}

// ─── the pieces ──────────────────────────────────────────────────────────────
function mmrChip(label, value) {
  if (value === null || value === undefined || value === '') return '';
  return `<span class="mmr-chip"><span class="mmr-chip-k">${esc(label)}</span>${esc(String(value))}</span>`;
}
// The books a page number can belong to. A row with no `book` is the Core Rulebook's.
const MMR_BOOKS = {
  core: { short: 'Core', long: 'Core Rulebook' },
  spiderverse: { short: 'Spider-Verse', long: 'Spider-Verse Expansion' },
  xmen: { short: 'X-Men', long: 'X-Men Expansion' },
  avengers: { short: 'Avengers', long: 'Avengers Expansion' },
  secretwars: { short: 'Secret Wars', long: 'Secret Wars Expansion' },
};
// A player's copy keeps `page` but not `book` (own.js copies the playable fields only), so
// pass the character too and the book comes from the profile it was copied from.
function mmrBookKey(row, ch) {
  const src = ch && ch.profile && typeof mmrProfile === 'function' ? mmrProfile(ch.profile) : null;
  return (row && row.book) || (src && src.book) || 'core';
}
const mmrBook = (row, ch) => MMR_BOOKS[mmrBookKey(row, ch)] || MMR_BOOKS.core;

// Whose wording a rule lookup prefers while one character is drawn. Where a later book
// rewords a rule, the generator keeps the earlier wording under `alt` (tools/build-rules.mjs):
// a Spider-Verse character's Infector names the Carrion Virus, an X-Men one's the Brood. An
// expansion's character reads their own book's wording; the core's read the latest, which is
// how Krakoan reaches Storm in its post-Krakoa form.
let _mmrRuleBook = null;
function mmrInBook(key, fn) {
  const was = _mmrRuleBook;
  _mmrRuleBook = key;
  try { return fn(); } finally { _mmrRuleBook = was; }
}
function mmrRuleVariant(r) {
  const k = _mmrRuleBook;
  if (!r || !k || k === 'core' || !r.alt || !r.alt[k]) return r;
  const out = Object.assign({}, r, r.alt[k], { book: k });
  delete out.alt; delete out.updates; delete out.updatesPage;
  return out;
}
// A rule's page. Core rows say only "p." as they always have; an expansion's says whose page.
function mmrPage(n, book) {
  if (!n) return '';
  const b = book && book !== 'core' && MMR_BOOKS[book] ? MMR_BOOKS[book].short + ' ' : '';
  return `<span class="mmr-page">${esc(b)}p.&nbsp;${esc(String(n))}</span>`;
}

// One tile per number you read every round. A grid of tiles rather than a column of
// rows: four short facts do not need four full-width lines.
function mmrVitalsHTML(p, ed) {
  if (ed) {
    let h = '<div class="mmr-fgrid">';
    h += mmrField('Rank', 'rank', p.rank, true);
    h += mmrField('Health', 'health', p.health, true);
    h += mmrField('Health DR', 'healthDR', p.healthDR, true);
    h += mmrField('Focus', 'focus', p.focus, true);
    h += mmrField('Focus DR', 'focusDR', p.focusDR, true);
    h += mmrField('Karma', 'karma', p.karma, true);
    h += mmrField('Initiative', 'init', p.init, true);
    h += `<div class="mmr-f"><label>Edge</label><label class="mmr-chk">`
      + `<input type="checkbox"${p.initEdge ? ' checked' : ''} onchange="mmrOwnSetBool('initEdge',this.checked)">`
      + ` on initiative</label></div>`;
    h += '</div>';
    // Speeds as the line the sheet already prints, parsed back — which is what makes a
    // speed addable and removable without a screen of its own.
    h += `<div class="mmr-f"><label>Speed</label><input class="mmr-in" value="${esc(mmrSpeedText(p))}"`
      + ` title="Name and number, comma separated: Run 6, Climb 3, Jump 30"`
      + ` oninput="mmrOwnSpeedsSet(this.value)"></div>`;
    return h;
  }
  const dr = n => (n ? `<span class="mmr-tile-s">DR ${esc(String(n))}</span>` : '');
  const tile = (k, v, sub) => `<div class="mmr-tile"><div class="mmr-tile-k">${esc(k)}</div>`
    + `<div class="mmr-tile-v">${esc(String(v))}</div>${sub || ''}</div>`;
  let h = '<div class="mmr-tiles">';
  h += tile('Health', p.health, dr(p.healthDR));
  h += tile('Focus', p.focus, dr(p.focusDR));
  h += tile('Karma', p.karma);
  h += tile('Initiative', mmrSigned(p.init), p.initEdge ? '<span class="mmr-tile-s">with an edge</span>' : '');
  h += '</div>';
  const sp = mmrSpeedText(p);
  if (sp) h += `<div class="mmr-kv"><span class="mmr-kv-k">Speed</span>${esc(sp)}</div>`;
  return h;
}

// Score, defense, check and damage for each of the six, in M.A.R.V.E.L. order. Capped:
// a four-column table of two-digit numbers has no use for 1,100px.
// A modifier, which is signed even when it is nothing: the table reads down a column,
// and a bare "0" beside "+6" looks like a different kind of number. mmrSigned stays as
// it is — it writes the roster rows a table syncs, and those are the book's own strings.
function mmrMod(n) { return (n >= 0 ? '+' : '') + n; }

function mmrAbilitiesHTML(p, ed) {
  const num = (v, fn, a, k) => `<input class="mmr-in mmr-in-n" type="number" value="${esc(String(v === undefined || v === null ? '' : v))}"`
    + ` oninput="${fn}('${a}','${k}',this.value)">`;
  let h = `<table class="mmr-abil${ed ? ' is-edit' : ''}"><thead><tr><th></th><th>Score</th><th>Def</th><th>Check</th><th>Damage</th></tr></thead><tbody>`;
  MMR_ABILITY_ORDER.forEach(([k, n]) => {
    const a = (p.abilities || {})[k] || {}, d = (p.damage || {})[k];
    if (ed) {
      // Score, Defense and Check are three independent trained numbers (§2): nothing
      // here derives anything, so all three are typeable and none of them argues.
      h += `<tr><th scope="row">${esc(n)}</th>`
        + `<td>${num(a.score, 'mmrOwnAbilitySet', k, 'score')}</td>`
        + `<td>${num(a.def, 'mmrOwnAbilitySet', k, 'def')}</td>`
        + `<td>${num(a.check, 'mmrOwnAbilitySet', k, 'check')}</td>`
        + `<td class="mmr-dmg-c">${num(d ? d.mult : '', 'mmrOwnDamageSet', k, 'mult')}`
        + `${num(d ? d.ability : '', 'mmrOwnDamageSet', k, 'ability')}</td></tr>`;
      return;
    }
    h += `<tr><th scope="row">${esc(n)}</th><td class="mmr-abil-s">${esc(String(a.score))}</td>`
      + `<td>${esc(String(a.def))}</td><td>${esc(mmrMod(a.check))}</td>`
      + `<td>${d ? esc('×' + d.mult + ' ' + mmrMod(d.ability)) : ''}</td></tr>`;
  });
  return h + '</tbody></table>'
    + (ed ? '<div class="mmr-hint">Damage is the multiplier and then the flat bonus.</div>' : '');
}

// ─── the hero sheet's top: big numbers, the way the printed sheet sets them ─────
// The narrow card in the Official tab keeps the compact table and tiles above; these are
// for the hero sheet, which has the page to itself. The abilities and the two tracks are
// what a player looks up every round, so they are the largest type on the page: one box
// per ability in M.A.R.V.E.L. order, the score big (it is what goes on an attack roll),
// Defense, the non-combat check and damage under it.
function mmrBandNum(v, fn, a, k, cls) {
  return `<input class="mmr-in mmr-in-n${cls ? ' ' + cls : ''}" type="number" value="${esc(String(v === undefined || v === null ? '' : v))}"`
    + ` oninput="${fn}('${a}','${k}',this.value)">`;
}
function mmrAbilityBandHTML(p, ed) {
  let h = `<div class="mmr-band${ed ? ' is-edit' : ''}">`;
  MMR_ABILITY_ORDER.forEach(([k, n]) => {
    const a = (p.abilities || {})[k] || {}, d = (p.damage || {})[k];
    const row = (lbl, v) => `<div class="mmr-ab-r"><span class="mmr-ab-k">${lbl}</span><span class="mmr-ab-n">${v}</span></div>`;
    // Reading your own sheet, the heading is the way into the roller for that ability.
    const go = !ed ? mmrRollRef('check', k) : '';
    h += (go && _mmrDieRefs && _mmrDieRefs[go])
      ? `<div class="mmr-ab"><button type="button" class="mmr-ab-h mmr-ab-go" data-r="${esc(go)}" onclick="sysOpenRoller(this.dataset.r,this)" title="Roll ${esc(n)}"><span class="mmr-ab-l">${esc(n[0])}</span>${esc(n)}</button>`
      : `<div class="mmr-ab"><div class="mmr-ab-h"><span class="mmr-ab-l">${esc(n[0])}</span>${esc(n)}</div>`;
    if (ed) {
      h += `<div class="mmr-ab-s">${mmrBandNum(a.score, 'mmrOwnAbilitySet', k, 'score', 'mmr-in-big')}</div>`
        + row('Defense', mmrBandNum(a.def, 'mmrOwnAbilitySet', k, 'def'))
        + row('Check', mmrBandNum(a.check, 'mmrOwnAbilitySet', k, 'check'))
        + row('Damage', `<span class="mmr-dmg-c">${mmrBandNum(d ? d.mult : '', 'mmrOwnDamageSet', k, 'mult')}`
          + `${mmrBandNum(d ? d.ability : '', 'mmrOwnDamageSet', k, 'ability')}</span>`);
    } else {
      const sc = a.score === undefined || a.score === null || a.score === '' ? '–' : mmrMod(+a.score);
      // The big number is what goes on an attack, so its die rolls the attack; the Check
      // row's die rolls the non-combat check.
      h += `<div class="mmr-ab-s">${esc(sc)}${mmrDieBtn(mmrRollRef('attack', k), 'Roll a ' + n + ' attack')}</div>`
        + row('Defense', esc(String(a.def === undefined || a.def === null ? '–' : a.def)))
        + row('Check', esc(a.check === undefined || a.check === null || a.check === '' ? '–' : mmrMod(+a.check))
          + mmrDieBtn(mmrRollRef('check', k), 'Roll a ' + n + ' check'))
        + (d ? row('Damage', esc('×' + d.mult + ' ' + mmrMod(d.ability))) : '');
    }
    h += '</div>';
  });
  return h + '</div>'
    + (ed ? '<div class="mmr-hint">Damage is the multiplier and then the flat bonus. Leave both empty for an ability that deals none.</div>' : '');
}

// Health and Focus as the two big boxes, everything else read once a scene beside them.
// `ch` is the hero whose own sheet this is: their Karma is a counter (dice.js keeps what
// is left of it) and their initiative has a die on it.
function mmrVitalsBandHTML(p, ed, ch) {
  const big = (k, v, drField, drV) => `<div class="mmr-vt"><div class="mmr-vt-k">${k}</div>`
    + (ed
      ? `<div class="mmr-vt-v">${mmrIn(k.toLowerCase(), v, true).replace('class="mmr-in"', 'class="mmr-in mmr-in-n mmr-in-big"')}</div>`
        + `<div class="mmr-vt-s"><label>DR</label>${mmrIn(drField, drV, true).replace('class="mmr-in"', 'class="mmr-in mmr-in-n"')}</div>`
      : `<div class="mmr-vt-v">${esc(String(v === undefined || v === null || v === '' ? '–' : v))}</div>`
        + `<div class="mmr-vt-s">DR ${esc(String(drV ? mmrSigned(drV) : 0))}</div>`)
    + '</div>';
  // Your own sheet, read: what is LEFT, with the maximum beside it (pools.js). The amount
  // is a text box on purpose: it writes nothing by being typed in, and the two buttons do.
  const track = (key, label, max, drV) => {
    const now = mmrPoolNow(ch, key), st = mmrPoolStatus(key, now, Number(max) || 0);
    return `<div class="mmr-vt is-track"><div class="mmr-vt-k">${label}</div>`
      + `<div class="mmr-vt-v"><span data-mmr-pool="${key}"${st ? ' class="is-down"' : ''}>${esc(String(now))}</span>`
      + `<span class="mmr-vt-max">/ ${esc(String(max === undefined || max === null || max === '' ? '–' : max))}</span></div>`
      + `<div class="mmr-vt-s">DR ${esc(String(drV ? mmrSigned(drV) : 0))}<span class="mmr-pool-st" data-mmr-status="${key}">${esc(st)}</span></div>`
      + `<div class="mmr-pool-ctl"><input class="mmr-pool-amt" id="mmr-amt-${key}" type="text" inputmode="numeric" placeholder="amount"`
      + ` title="How much ${label} to lose or gain. Empty is 1." onkeydown="if(event.key==='Enter'){event.preventDefault();mmrPoolApply('${key}',-1)}">`
      + `<button class="btn btn-secondary btn-xs" onclick="mmrPoolApply('${key}',-1)" title="Lose that much ${label}">− Lose</button>`
      + `<button class="btn btn-secondary btn-xs" onclick="mmrPoolApply('${key}',1)" title="Gain that much ${label}, up to the maximum">+ Gain</button>`
      + `<button class="mmr-linkbtn" onclick="mmrPoolReset('${key}')" title="Back to full">full</button></div></div>`;
  };
  const tracked = !ed && ch && typeof mmrPoolNow === 'function';
  let h = `<div class="mmr-vband${ed ? ' is-edit' : ''}">`;
  h += tracked ? track('health', 'Health', p.health, p.healthDR) : big('Health', p.health, 'healthDR', p.healthDR);
  h += tracked ? track('focus', 'Focus', p.focus, p.focusDR) : big('Focus', p.focus, 'focusDR', p.focusDR);
  h += '<div class="mmr-vt is-misc">';
  if (ed) {
    h += '<div class="mmr-fgrid">' + mmrField('Rank', 'rank', p.rank, true) + mmrField('Karma', 'karma', p.karma, true)
      + mmrField('Initiative', 'init', p.init, true)
      + `<div class="mmr-f"><label>Edge</label><label class="mmr-chk">`
      + `<input type="checkbox"${p.initEdge ? ' checked' : ''} onchange="mmrOwnSetBool('initEdge',this.checked)">`
      + ` on initiative</label></div></div>`
      + `<div class="mmr-f"><label>Speed</label><input class="mmr-in" value="${esc(mmrSpeedText(p))}"`
      + ` title="Name and number, comma separated: Run 6, Climb 3, Jump 30"`
      + ` oninput="mmrOwnSpeedsSet(this.value)"></div>`;
  } else {
    const mini = (k, v, sub) => `<div class="mmr-vm"><div class="mmr-vt-k">${k}</div><div class="mmr-vm-v">${v}</div>${sub || ''}</div>`;
    const karma = (ch && typeof mmrKarmaNow === 'function')
      ? mini('Karma', `<span class="mmr-karma"><button class="mmr-pm" onclick="mmrKarmaAdd(-1)" title="Spend a point of Karma">−</button>`
        + `<span data-mmr-karma>${esc(String(mmrKarmaNow(ch)))}</span>`
        + `<button class="mmr-pm" onclick="mmrKarmaAdd(1)" title="Gain a point of Karma">+</button></span>`,
        `<div class="mmr-vt-s">of ${esc(String(p.karma))} · <button class="mmr-linkbtn" onclick="mmrKarmaReset()" title="Karma returns in full after a decent night's sleep">reset</button></div>`)
      : mini('Karma', esc(String(p.karma)));
    h += '<div class="mmr-vms">' + karma
      + mini('Initiative', esc(mmrSigned(p.init)) + (ch ? mmrDieBtn(mmrRollRef('init', 'init'), 'Roll initiative') : ''),
        p.initEdge ? '<div class="mmr-vt-s">with an edge</div>' : '') + '</div>';
    // One span per speed, so a phone can stack them in the narrow third box and a wide
    // card can run them along one line.
    const sp = Object.keys(p.speeds || {}).map(k => `<span class="mmr-vsp-i"><span>${esc(k[0].toUpperCase() + k.slice(1))}</span> <b>${esc(String(p.speeds[k]))}</b></span>`);
    if (sp.length) h += `<div class="mmr-vsp"><div class="mmr-vt-k">Speed</div>${sp.join('')}</div>`;
  }
  return h + '</div></div>';
}

// A power: name, the chips that decide whether you can use it this turn, then the rule.
// `lookup` is for an iconic item's list, where a name may be an item power (Stackable).
function mmrPowerCardHTML(printedName, ed, lookup) {
  const r = (lookup || mmrPowerRule)(printedName);
  if (!r) return '';          // an empty name in a hand-typed list
  const u = r.rule || {};
  let h = '<div class="mmr-pow">';
  h += `<div class="mmr-pow-h"><span class="mmr-pow-n">${esc(r.name)}${mmrDieBtn(mmrRollRef('power', printedName), 'Roll ' + r.name)}</span>${mmrPage(u.page, u.book)}`
    // The printed name, not the resolved one: removing is removing the row on the
    // sheet, which may carry its own particulars — "Elemental Protection 3 (30 points)".
    + (ed ? mmrRmBtn('powers', printedName) : '') + '</div>';
  if (r.note) h += `<div class="mmr-pow-note">${esc(r.note)}</div>`;
  const chips = mmrChip('', u.action) + mmrChip('', u.duration)
    + mmrChip('Cost', u.cost) + mmrChip('Range', u.range) + mmrChip('Rank', u.rank);
  if (chips) h += `<div class="mmr-chips">${chips}</div>`;
  if (u.effect) h += `<div class="mmr-eff">${esc(u.effect)}</div>`;
  else h += `<div class="mmr-eff mmr-eff-none">No rules text for this one — it is named on the profile but not described in the Core Rulebook.</div>`;
  if (u.trigger) h += `<div class="mmr-eff mmr-sub"><span class="mmr-kv-k">Trigger</span>${esc(u.trigger)}</div>`;
  if (u.prereqs && u.prereqs.length) h += `<div class="mmr-eff mmr-sub"><span class="mmr-kv-k">Needs</span>${esc(u.prereqs.join(', '))}</div>`;
  return h + '</div>';
}

function mmrPowersHTML(p, ed) {
  const groups = mmrPowerGroups(p);
  if (!groups.length && !ed) return '';
  let h = '';
  groups.forEach(g => {
    h += `<div class="mmr-set"><div class="mmr-set-h"><span class="mmr-set-n">${esc(mmrSetLabel(g.set))}</span>`
      + `<span class="mmr-set-c">${g.names.length}</span></div><div class="mmr-pow-grid">`;
    g.names.forEach(n => { h += mmrPowerCardHTML(n, ed); });
    h += '</div></div>';
  });
  if (ed) h += mmrAddRowHTML('powers', 'mmr-dl-powers', 'power');
  return h;
}

// Traits and tags: a name, the character's own particulars if the book prints any, and
// the rule. Denser than a power card because most of them are two sentences.
function mmrLabelListHTML(names, lookup, ed, kind) {
  let h = '<div class="mmr-defs">';
  (names || []).forEach(raw => {
    const r = lookup(raw);
    if (!r) return;
    const u = r.rule || {};
    h += '<div class="mmr-def">';
    h += `<div class="mmr-def-h"><span class="mmr-def-n">${esc(r.name)}</span>${mmrPage(u.page, u.book)}`
      + (ed && kind ? mmrRmBtn(kind, raw) : '') + '</div>';
    if (r.note) h += `<div class="mmr-pow-note">${esc(r.note)}</div>`;
    if (u.effect) h += `<div class="mmr-eff">${esc(u.effect)}</div>`;
    else if (ed) h += `<div class="mmr-eff mmr-eff-none">Not a name the Core Rulebook describes, so there is no rule to show.</div>`;
    h += '</div>';
  });
  h += '</div>';
  if (ed && kind) h += mmrAddRowHTML(kind, 'mmr-dl-' + kind, kind === 'traits' ? 'trait' : 'tag');
  return h;
}

function mmrBackgroundHTML(p, ed) {
  if (ed) {
    return '<div class="mmr-fgrid is-wide">'
      + mmrField('Real name', 'realName', p.realName)
      + mmrField('Origin', 'origin', p.origin)
      + mmrField('Occupation', 'occupation', p.occupation)
      + mmrField('Size', 'size', p.size)
      + mmrField('Teams', 'teams', p.teams)
      + mmrField('Base', 'base', p.base)
      + '</div>';
  }
  const kv = (k, v) => (v === null || v === undefined || v === '') ? ''
    : `<div class="mmr-kv"><span class="mmr-kv-k">${esc(k)}</span>${esc(String(v))}</div>`;
  return kv('Real name', p.realName) + kv('Origin', p.origin) + kv('Occupation', p.occupation)
    + kv('Size', p.size) + kv('Teams', p.teams) + kv('Base', p.base);
}

// ─── the loadout switcher: Tony's armors ─────────────────────────────────────
// The switcher lives in the head row, beside Rank and the book page, because it is the
// one control you reach for mid-fight. "Base" is the sheet with no overlay on it.
function mmrLoadoutBarHTML(ch) {
  const list = mmrLoadouts(ch);
  const active = ch.activeLoadout || 'base';
  if (!list.length) {
    return `<div class="mmr-lo-bar"><button class="btn btn-secondary btn-xs" onclick="mmrLoadoutNew()"`
      + ` title="A second set of powers and numbers for the same character — a battle suit, a transformation, a form">`
      + `+ Loadout</button><span class="mmr-hint">More than one armor, or a transformed state.</span></div>`;
  }
  let h = '<div class="mmr-lo-bar"><span class="mmr-kv-k">Loadout</span><div class="mmr-lo-tabs">';
  const tab = (id, name) => `<button class="btn btn-xs ${active === id ? 'btn-gold' : 'btn-secondary'}"`
    + ` data-n="${esc(id)}" onclick="mmrLoadoutActivate(this.dataset.n)">${esc(name)}</button>`;
  h += tab('base', 'Base');
  list.forEach(l => { h += tab(l.id, l.name || 'Unnamed'); });
  h += '</div>';
  const on = list.filter(l => l.id === active)[0];
  if (on && ((on.add && on.add.items) || []).some(x => x && x.kind === 'Battle Suit')) {
    h += `<button class="btn btn-secondary btn-xs" onclick="mmrLoadoutActivate('base')" title="Back to the base sheet">Take off</button>`;
  }
  h += `<button class="btn btn-secondary btn-xs" onclick="mmrLoadoutNew()" title="Add another loadout">+</button>`;
  return h + '</div>';
}

// What each one changes, which is the screen the overlay exists for.
let _mmrLosOpen = false;
function mmrLoadoutsCardHTML(ch) {
  const list = mmrLoadouts(ch);
  if (!list.length) return '';
  const active = ch.activeLoadout || 'base';
  const show = v => (v === true ? 'yes' : v === false ? 'no' : (v === '' || v === null || v === undefined) ? '—' : String(v));
  let h = '';
  list.forEach(l => {
    const d = mmrLoadoutDelta(ch, l);
    h += `<div class="mmr-lo${active === l.id ? ' is-on' : ''}">`;
    h += `<div class="mmr-lo-h"><span class="mmr-lo-n">${esc(l.name || 'Unnamed')}</span>`
      + (active === l.id ? '<span class="mmr-chip">on</span>' : '')
      + `<span class="mmr-lo-acts">`
      + (active === l.id
        ? `<button class="btn btn-secondary btn-xs" onclick="mmrLoadoutActivate('base')">Take off</button>`
        : `<button class="btn btn-gold btn-xs" data-n="${esc(l.id)}" onclick="mmrLoadoutActivate(this.dataset.n)">Wear</button>`)
      + `<button class="btn btn-secondary btn-xs" data-n="${esc(l.id)}" onclick="mmrLoadoutRename(this.dataset.n)">Rename</button>`
      + `<button class="btn btn-secondary btn-xs" data-n="${esc(l.id)}" onclick="mmrLoadoutDuplicate(this.dataset.n)">Duplicate</button>`
      + `<button class="btn btn-secondary btn-xs" data-n="${esc(l.id)}" onclick="mmrLoadoutDelete(this.dataset.n)">Delete</button>`
      + `</span></div>`;
    h += `<input class="mmr-in" value="${esc(l.note || '')}" placeholder="A note — where it came from, when you wear it"`
      + ` data-n="${esc(l.id)}" oninput="mmrLoadoutNote(this.dataset.n,this.value)">`;
    if (!d.length) h += `<div class="mmr-hint">Changes nothing yet. Wear it, then edit — everything you change while it is on belongs to it.</div>`;
    else {
      h += '<ul class="mmr-delta">';
      d.forEach(x => {
        if (x.how === 'add') h += `<li class="is-add">+ ${esc(x.what)} <b>${esc(x.text)}</b></li>`;
        else if (x.how === 'remove') h += `<li class="is-rm">− ${esc(x.what)} <b>${esc(x.text)}</b></li>`;
        else h += `<li class="is-set">${esc(x.what)} <span class="mmr-was">${esc(show(x.from))}</span> → <b>${esc(show(x.to))}</b></li>`;
      });
      h += '</ul>';
    }
    h += '</div>';
  });
  return h;
}

// ─── the book changing under a copy ──────────────────────────────────────────
function mmrDriftHTML(ch) {
  const drift = mmrProfileDrift(ch);
  if (!drift.length) return '';
  let h = `<section class="card mmr-card mmr-wide mmr-drift"><div class="label mmr-card-t">The book's row has changed</div>`;
  h += `<div class="mmr-hint">This ${esc(lex('hero'))} was copied from the Core Rulebook, and the pack's data for `
    + `${esc(drift.length === 1 ? 'one field' : drift.length + ' fields')} has been corrected since. Yours is untouched — take across only what you want.</div>`;
  h += '<div class="mmr-add">';
  drift.forEach(f => {
    h += `<button class="btn btn-secondary btn-xs" data-n="${esc(f.field)}" onclick="mmrTakeBookField(this.dataset.n)">`
      + `Take the book's ${esc(f.label)}</button>`;
  });
  h += `<button class="btn btn-secondary btn-xs" onclick="mmrDismissDrift()" title="Keep yours and stop asking">Keep mine</button>`;
  return h + '</div></section>';
}

// ─── the legality report ─────────────────────────────────────────────────────
// Held in a variable rather than recomputed on every paint, so pressing the button is
// what runs it and the sheet does not quietly audit you while you read it.
let _mmrReport = null;
function mmrRunReport() {
  const ch = S && S.char;
  _mmrReport = mmrLegalityReport(mmrEffective(ch)) || [];
  renderHero();
}
function mmrClearReport() { _mmrReport = null; renderHero(); }
function mmrReportHTML() {
  if (!_mmrReport) return '';
  let h = `<section class="card mmr-card mmr-wide mmr-report"><div class="label mmr-card-t">Against the rules`
    + `<button class="btn btn-secondary btn-xs" onclick="mmrClearReport()">Close</button></div>`;
  if (!_mmrReport.length) h += `<div class="mmr-hint">Nothing to flag: the vitals follow the formulas, every name is in the book, and every prerequisite is met.</div>`;
  else {
    h += '<ul class="mmr-delta">';
    _mmrReport.forEach(r => { h += `<li><b>${esc(r.what)}</b> ${esc(r.text)}</li>`; });
    h += '</ul>';
  }
  h += `<div class="mmr-hint">Nothing here is enforced, and the book's own characters trip it: Black Widow prints `
    + `Counterstrike Technique without Fast Strikes. Defense and non-combat Checks are not checked at all, because size and powers move them `
    + `legitimately. The pick budget arrives with the creation wizard.</div>`;
  return h + '</section>';
}

// ─── the whole block ─────────────────────────────────────────────────────────
// `wide` is the hero sheet, which has the page to itself; the Official tab draws the
// same block inside a 250px card and passes nothing. `ch` means this is somebody's own
// character — loadouts, drift and the report hang off it — and `edit` turns the numbers
// into fields.
function mmrStatBlockHTML(p, opts) {
  return mmrInBook(mmrBookKey(p, opts && opts.ch), () => mmrStatBlockBody(p, opts));
}
function mmrStatBlockBody(p, opts) {
  opts = opts || {};
  if (p.rankX) return mmrRankXBody(p, opts);
  const ed = !!opts.edit;
  const ch = opts.ch || null;
  const card = (cls, title, body, extra) => body
    ? `<section class="card mmr-card ${cls || ''}"><div class="label mmr-card-t">${esc(title)}${extra || ''}</div>${body}</section>`
    : '';
  let h = opts.wide ? '<div class="mmr-sheet">' : '<div class="mmr-sheet is-narrow">';
  h += `<div class="mmr-head mmr-wide"><div class="mmr-head-m">`
    + `<span class="mmr-rank">Rank ${esc(String(p.rank))}</span>`
    + `<span class="mmr-kind">${esc(MMR_KIND_LABEL[p.kind] || '')}</span>`
    + (ch && mmrLoadoutName(ch) ? `<span class="mmr-lo-now">${esc(mmrLoadoutName(ch))}</span>` : '')
    + (p.page ? `<span class="mmr-page">${esc(mmrBook(p, ch).short)} p.&nbsp;${esc(String(p.page))}</span>` : '')
    + '</div>'
    // The Official tab keeps one switch above the whole shelf, so a card inside it must
    // not add a second one of its own.
    + (opts.toggle ? mmrRulesBtnHTML() : '')
    + (ch ? `<button class="btn btn-secondary btn-xs" onclick="mmrRunReport()" title="What a strict reading of the creation rules would say about this sheet">Check the rules</button>` : '')
    + '</div>';
  if (ch) h += `<div class="mmr-wide">${mmrLoadoutBarHTML(ch)}</div>`;
  // Which of the two an edit lands on. Guessing wrong here is how somebody edits Tony
  // and finds they have edited the suit, so the sheet says it outright.
  if (ed && ch) {
    const lo = mmrLoadoutName(ch);
    h += `<div class="mmr-wide mmr-edit-note">${lo
      ? 'Editing <b>' + esc(lo) + '</b> — what you change here belongs to this loadout, and the base sheet keeps its own values. Items are the exception: one you add goes on the base sheet, and an edit lands on the item wherever it lives.'
      : 'Editing the base sheet — what you change here is true of this ' + esc(lex('hero')) + ' in every loadout.'}</div>`;
  }
  if (opts.wide) {
    // The page to itself: abilities across the top, the two tracks under them, and the
    // background — six short text fields — taking a row of its own below.
    h += card('mmr-wide is-band', 'Abilities', mmrAbilityBandHTML(p, ed));
    h += card('mmr-wide is-vband', 'Vitals', mmrVitalsBandHTML(p, ed, ch));
    h += card('mmr-wide is-bg is-bg-wide' + (ed ? ' is-edit' : ''), 'Background', mmrBackgroundHTML(p, ed));
  } else {
    h += card('is-vitals', 'Vitals', mmrVitalsHTML(p, ed));
    h += card('is-abil' + (ed ? ' is-edit' : ''), 'Abilities', mmrAbilitiesHTML(p, ed));
    h += card('is-bg' + (ed ? ' is-edit' : ''), 'Background', mmrBackgroundHTML(p, ed));
  }
  if (p.formNote || ed) h += card('mmr-wide', 'Note', ed
    ? `<textarea class="mmr-in" rows="2" oninput="mmrOwnSet('formNote',this.value)" placeholder="A rules note — an alternate form, a condition">${esc(p.formNote || '')}</textarea>`
    : `<div class="mmr-eff mmr-eff-on">${esc(p.formNote)}</div>`);
  const powers = mmrPowersHTML(p, ed);
  if (powers) h += card('mmr-wide is-powers', 'Powers', powers);
  // A player's own copy edits its items in place, the book's included (items.js); the
  // Official tab and a table's copy draw the book's box as printed.
  const stowed = mmrStowedSuits(ch).map(x => x.it);
  if ((p.items && p.items.length) || (ed && ch) || stowed.length) {
    const all = (p.items || []).concat(stowed);
    h += card('mmr-wide is-powers', all.length ? mmrItemsTitle(all) : 'Iconic items & battle suits', mmrItemsCardHTML(p, ch, ed));
  }
  if (!ch && p.id) {
    const suits = mmrProfileSuitsHTML(p.id);
    if (suits) h += card('mmr-wide is-powers', 'Battle suits', suits);
  }
  if (ch) {
    const miss = mmrWardrobeMissing(ch);
    if (miss.length) h += card('mmr-wide', 'Battle suits', `<div class="mmr-hint">The Avengers Expansion prints ${miss.length} suit${miss.length === 1 ? '' : 's'} for this character `
      + `(${esc(miss.map(it => it.name).join(', '))}), with what they become in each.</div>`
      + `<div class="mmr-add"><button class="btn btn-gold btn-xs" onclick="mmrWardrobeAdd()">Add them as loadouts</button></div>`);
  }
  // Vehicles and starships the player has given this hero (shelf.js), stats from the book.
  if (ch && typeof mmrRidesCardHTML === 'function') {
    const rides = mmrRidesCardHTML(p, ed);
    if (rides) h += card('mmr-wide is-powers', 'Vehicles & starships', rides);
  }
  if ((p.traits && p.traits.length) || ed) h += card('mmr-wide', 'Traits', mmrLabelListHTML(p.traits, mmrTraitRule, ed, 'traits'));
  if ((p.tags && p.tags.length) || ed) h += card('mmr-wide', 'Tags', mmrLabelListHTML(p.tags, mmrTagRule, ed, 'tags'));
  const origins = mmrOriginParts(p.origin);
  if (origins.length) h += card('mmr-wide', origins.length > 1 ? 'Origins' : 'Origin', mmrLabelListHTML(origins, mmrOriginRule));
  const later = mmrProfileNotesHTML(p.id || (ch && ch.profile));
  if (later) h += card('mmr-wide', 'From later books', '<div class="mmr-defs">' + later + '</div>');
  const printings = typeof mmrPrintingsHTML === 'function' ? mmrPrintingsHTML(p.id || (ch && ch.profile)) : '';
  if (printings) h += card('mmr-wide', 'Also printed as', printings);
  // The list of what each loadout changes ran to a screen per armor and sat open in the
  // middle of the sheet. Reading, it is gone: the switcher under the name and the suit
  // cards say what is on. Editing, it is there to rename, copy or delete one, folded shut.
  if (ch && ed && mmrLoadouts(ch).length) {
    h += card('mmr-wide mmr-los', 'Loadouts', `<details class="mmr-fold"${_mmrLosOpen ? ' open' : ''} ontoggle="_mmrLosOpen=this.open">`
      + `<summary>Rename, duplicate or delete a loadout, and see what each one changes (${mmrLoadouts(ch).length})</summary>`
      + mmrLoadoutsCardHTML(ch) + '</details>');
  }
  const story = (field, t) => ed
    ? `<textarea class="mmr-in" rows="6" oninput="mmrOwnSet('${field}',this.value)">${esc(t || '')}</textarea>`
    : `<div class="mmr-prose">${esc(t)}</div>`;
  if (p.history || ed) h += card('mmr-wide', 'History', story('history', p.history));
  if (p.personality || ed) h += card('mmr-wide', 'Personality', story('personality', p.personality));
  if (ch) h += mmrDriftHTML(ch) + mmrReportHTML();
  if (ed) {
    h += mmrDataList('mmr-dl-powers', Object.keys(MMR_POWER_RULES));
    h += mmrDataList('mmr-dl-traits', Object.keys(MMR_TRAIT_RULES));
    h += mmrDataList('mmr-dl-tags', Object.keys(MMR_TAG_RULES));
    if (ch) {
      h += mmrDataList('mmr-dl-items', Object.keys(mmrItemCatalog()));
      h += mmrDataList('mmr-dl-itempowers', Object.keys(MMR_POWER_RULES).concat(Object.keys(MMR_ITEM_RULES).filter(k => MMR_ITEM_RULES[k].kind === 'power')).sort());
      h += mmrDataList('mmr-dl-restrictions', MMR_RESTRICTION_SUGGEST);
      h += mmrDataList('mmr-dl-origins', Object.keys(typeof MMR_ORIGINS === 'undefined' ? {} : MMR_ORIGINS));
    }
  }
  return h + '</div>';
}

// ─── Rank X (Secret Wars) ────────────────────────────────────────────────────
// Galactus, the Beyonders, the Molecule Man: the page prints no numbers at all, because
// "they make even Rank 6 seem puny". What it prints instead is how the being behaves and
// what it can do in words: narrative powers, limitations and items, every one with its
// rule. Read-only, because only an official card or a table's copy ever shows one; there
// is no hero sheet to play (mmrPlayProfile refuses).
function mmrRankXBody(p, opts) {
  const card = (cls, title, body) => body
    ? `<section class="card mmr-card ${cls || ''}"><div class="label mmr-card-t">${esc(title)}</div>${body}</section>` : '';
  const kv = (k, v) => (v ? `<div class="mmr-kv"><span class="mmr-kv-k">${esc(k)}</span>${esc(String(v))}</div>` : '');
  let h = opts.wide ? '<div class="mmr-sheet">' : '<div class="mmr-sheet is-narrow">';
  h += `<div class="mmr-head mmr-wide"><div class="mmr-head-m">`
    + `<span class="mmr-rank">Rank X</span>`
    + `<span class="mmr-kind">${esc(MMR_KIND_LABEL[p.kind] || '')}</span>`
    + (p.page ? `<span class="mmr-page">${esc(mmrBook(p).short)} p.&nbsp;${esc(String(p.page))}</span>` : '')
    + '</div>' + (opts.toggle ? mmrRulesBtnHTML() : '') + '</div>';
  h += card('mmr-wide is-bg is-bg-wide', 'Background', kv('Other names', p.otherNames) + kv('Origin', p.origin)
    + kv('Size', p.size) + kv('Associates', p.associates) + kv('Base', p.base));
  h += card('mmr-wide', 'Standard behavior', p.behavior ? `<div class="mmr-prose">${esc(p.behavior)}</div>` : '');
  const powers = mmrPowersHTML(p, false);
  h += card('mmr-wide is-powers', 'Narrative powers', powers);
  h += card('mmr-wide', 'Narrative limitations', (p.limitations || []).length ? mmrLabelListHTML(p.limitations, mmrLimitationRule) : '');
  h += card('mmr-wide', 'Narrative items', (p.narrativeItems || []).length ? mmrLabelListHTML(p.narrativeItems, mmrItemRule) : '');
  h += card('mmr-wide', 'Traits', (p.traits || []).length ? mmrLabelListHTML(p.traits, mmrTraitRule) : '');
  h += card('mmr-wide', 'Tags', (p.tags || []).length ? mmrLabelListHTML(p.tags, mmrTagRule) : '');
  h += card('mmr-wide', 'History', p.history ? `<div class="mmr-prose">${esc(p.history)}</div>` : '');
  return h + '</div>';
}

// What the sheet shows of a character a save OWNS — which, for one copied from the
// book, is their own data now and not the book's row (own.js). A hand-built one gets
// the blocks in SYS.schema and, at M4, the wizard; until then it is pointed at the
// characters that do work.
function mmrSheetExtra(ch) {
  mmrApplyRulesPref();
  // The migration runs on the way past. It does not save itself — it is also called
  // from the roster mirror, which runs inside save() — so this is where it gets
  // written down.
  const fresh = (ch && !ch.sheet && ch.profile) ? mmrMigrateChar(ch) : false;
  // Items need ids before the builder can address one (the book's boxes carry none).
  const ided = (typeof mmrItemEnsureIds === 'function') ? mmrItemEnsureIds(ch) : false;
  const eff = mmrEffective(ch);
  if (eff) {
    if ((fresh || ided) && typeof save === 'function') save();
    const edit = (typeof sysEditing === 'function') ? sysEditing() : false;
    // Reading your own sheet, the things you can roll carry a die (dice.js). Not while
    // editing: a button beside a field you are typing in is a roll you did not mean.
    _mmrDieRefs = edit ? null : mmrDieRefsFor(ch);
    try {
      return mmrStatBlockHTML(eff, { wide: true, toggle: true, ch: ch, edit: edit });
    } finally { _mmrDieRefs = null; }
  }
  if (ch && sysCharName(ch)) return '';
  return `<div class="card tac" style="padding:20px">`
    + `<div class="fw-700 mb-1">No ${esc(lex('hero'))} yet</div>`
    + `<div class="text-muted mb-3" style="font-size:13px">Pick one of the ${MMR_PROFILES.length} official characters to play. Once they are yours, everything on the sheet is yours to change.</div>`
    + `<button class="btn btn-primary" onclick="showTab('npcs')">Browse the official characters</button></div>`;
}

// ─── the copy a table keeps ──────────────────────────────────────────────────
// A roster row is flat text, because that is what syncs: "Spider-Powers: Spider-Sense,
// Webcasting; Basic: Mighty 1". A Narrator reading that mid-fight is back where they
// started — names, and then go and find the book. So the names on the row get their
// rules underneath, and they are the row's OWN names: if the Narrator edited their
// copy, their list is what is looked up, and anything the book has no entry for simply
// shows no rule rather than the book's idea of what they meant.
function mmrSplitList(text) {
  return String(text === undefined || text === null ? '' : text)
    .split(',').map(s => s.trim()).filter(Boolean);
}
function mmrRowPowerGroups(n) {
  // An untouched copy still matches the profile it came from, and the profile has the
  // powers as data — which is the only way to be sure of a name that contains a comma.
  const p = n && n.profile ? mmrProfile(n.profile) : null;
  if (p && n.powers === mmrPowerText(p)) return mmrPowerGroups(p);
  return String(n && n.powers ? n.powers : '').split(';').map(chunk => {
    const i = chunk.indexOf(':');
    const set = i > 0 ? chunk.slice(0, i).trim() : '';
    return { set: set, names: mmrSplitList(i > 0 ? chunk.slice(i + 1) : chunk) };
  }).filter(g => g.names.length);
}
function mmrNpcRulesHTML(n) {
  return mmrInBook(mmrBookKey(n, n), () => mmrNpcRulesBody(n));
}
function mmrNpcRulesBody(n) {
  if (!n) return '';
  const groups = mmrRowPowerGroups(n);
  const traits = mmrSplitList(n.traits), tags = mmrSplitList(n.tags);
  const limits = mmrSplitList(n.limitations), nItems = mmrSplitList(n.narrativeItems);
  if (!groups.length && !traits.length && !tags.length && !n.items && !limits.length && !nItems.length && !String(n.origin || '').trim()) return '';
  mmrApplyRulesPref();
  const sec = (title, body) => body
    ? `<div class="label mb-1" style="margin-top:10px">${esc(title)}</div>${body}` : '';
  let h = '<div class="mmr-npc-rules">';
  h += '<div class="mmr-head" style="margin-bottom:4px">' + mmrRulesBtnHTML() + '</div>';
  h += sec('Powers', groups.map(g => `<div class="mmr-set"><div class="mmr-set-h">`
    + `<span class="mmr-set-n">${esc(mmrSetLabel(g.set))}</span>`
    + `<span class="mmr-set-c">${g.names.length}</span></div><div class="mmr-pow-grid">`
    // Not `.map(mmrPowerCardHTML)`: map would hand the index in as the edit flag and a
    // Narrator's read-only card would sprout remove buttons from the second power on.
    + g.names.map(n => mmrPowerCardHTML(n)).join('') + '</div></div>').join(''));
  // Items: an untouched copy shows the book's boxes with their rules; an edited one is the
  // Narrator's own text, shown as written.
  const p = n.profile ? mmrProfile(n.profile) : null;
  if (p && p.items && p.items.length && n.items === mmrItemText(p)) h += sec(mmrItemsTitle(p.items), mmrItemsHTML(p.items));
  else if (n.items) h += sec('Items', `<div class="mmr-eff" style="white-space:pre-line">${esc(n.items)}</div>`);
  // Rank X (Secret Wars): names, so a name with no rule (Galactus' Taa II) just shows as itself.
  h += sec('Narrative limitations', limits.length ? mmrLabelListHTML(limits, mmrLimitationRule) : '');
  h += sec('Narrative items', nItems.length ? mmrLabelListHTML(nItems, mmrItemRule) : '');
  h += sec('Traits', traits.length ? mmrLabelListHTML(traits, mmrTraitRule) : '');
  h += sec('Tags', tags.length ? mmrLabelListHTML(tags, mmrTagRule) : '');
  const origins = mmrOriginParts(n.origin);
  h += sec(origins.length > 1 ? 'Origins' : 'Origin', origins.length ? mmrLabelListHTML(origins, mmrOriginRule) : '');
  const later = mmrProfileNotesHTML(n.profile);
  h += sec('From later books', later ? '<div class="mmr-defs">' + later + '</div>' : '');
  return h + '</div>';
}

// ─── on paper ────────────────────────────────────────────────────────────────
// The printed sheet used to be this block with its tags stripped out, which for a
// character out of the book is 2,000 words of one paragraph. Same content, set as the
// print stylesheet's own blocks: two columns, powers under their sets, and the rule
// under every name — the point of printing it is to not need the book beside you.
function mmrSheetPrintHTML(ch) {
  return mmrInBook(mmrBookKey(null, ch), () => mmrSheetPrintBody(ch));
}
// The rules alone: every power, trait and tag the character has, with what each one
// does, and nothing else. The books' printed characters (the starter set's most of all)
// give the names and leave the rules in another chapter, so a player spends the session
// looking things up. This is the page that ends that.
function mmrSheetPrintRules(ch) {
  return mmrInBook(mmrBookKey(null, ch), () => {
    const html = mmrSheetPrintBody(ch, true);
    if (!html) return null;
    const lo = mmrLoadoutName(ch);
    return { html: html, kicker: 'Powers, traits & tags' + (lo ? ' · ' + lo : '') };
  });
}
// `only`: the rules alone (above), returned as the entries without the page around them.
function mmrSheetPrintBody(ch, only) {
  // The effective sheet, so the page you carry to the table is the armor you have on.
  const p = mmrEffective(ch);
  if (!p) return '';
  if (only) return mmrSheetPrintEntries(ch, p, true);
  return mmrSheetPrintTop(ch, p) + '<div class="pr-cols">' + mmrSheetPrintEntries(ch, p, false) + '</div>';
}
function mmrSheetPrintTop(ch, p) {
  const lo = mmrLoadoutName(ch);
  const E = (typeof prE === 'function') ? prE : (s => esc(String(s)));
  const blk = (title, body, wide) => body
    ? `<div class="pr-blk${wide ? ' pr-wide' : ''}"><div class="pr-blk-t">${E(title)}</div>${body}</div>` : '';
  const rows = pairs => '<table class="pr-t"><tbody>' + pairs.filter(r => r[1] !== '' && r[1] !== null && r[1] !== undefined)
    .map(r => `<tr><td class="pr-nm">${E(r[0])}</td><td class="pr-n">${E(String(r[1]))}</td></tr>`).join('') + '</tbody></table>';

  let h = `<div class="pr-note">Rank ${E(String(p.rank))} · ${E(MMR_KIND_LABEL[p.kind] || '')}`
    + (lo ? ' · ' + E(lo) : '')
    + (p.page ? ' · ' + E(mmrBook(p, ch).long) + ' p. ' + E(String(p.page)) : '')
    + (mmrLoadouts(ch).length > 1 || (mmrLoadouts(ch).length === 1 && !lo)
      ? '<br>Other loadouts: ' + E(mmrLoadouts(ch).filter(l => l.name !== lo).map(l => l.name || 'Unnamed').join(', '))
      : '')
    + (p.formNote ? '<br>' + E(p.formNote) : '') + '</div>';
  // The top of the page is the screen's top: the six abilities as boxes across the full
  // width, score biggest, then Health and Focus as boxes with room to write what they
  // are now. Black frames and no fills, so the ink saver has nothing to take away.
  const dash = v => (v === undefined || v === null || v === '' ? '–' : v);
  // .pr-top is one row on a landscape page and two on a portrait one (core/print.js).
  h += '<div class="pr-top"><div class="pr-band">' + MMR_ABILITY_ORDER.map(([k, n]) => {
    const a = (p.abilities || {})[k] || {}, d = (p.damage || {})[k];
    const r = (lbl, v) => `<div class="pr-ab-r"><span class="pr-ab-k">${lbl}</span><span class="pr-ab-n">${E(String(v))}</span></div>`;
    return `<div class="pr-ab"><div class="pr-ab-h"><span class="pr-ab-l">${E(n[0])}</span>${E(n)}</div>`
      + `<div class="pr-ab-s">${E(a.score === undefined || a.score === null || a.score === '' ? '–' : mmrMod(+a.score))}</div>`
      + r('Defense', dash(a.def)) + r('Check', a.check === undefined || a.check === null || a.check === '' ? '–' : mmrMod(+a.check))
      + (d ? r('Damage', '×' + d.mult + ' ' + mmrMod(d.ability)) : '')
      + '</div>';
  }).join('') + '</div>';
  const track = (k, v, dr) => `<div class="pr-vt"><div class="pr-vt-k">${k}</div>`
    + `<div class="pr-vt-row"><div><div class="pr-vt-v">${E(String(dash(v)))}</div>`
    + `<div class="pr-vt-s">max · DR ${E(String(dr ? mmrSigned(dr) : 0))}</div></div>`
    + `<div class="pr-vt-now"><span>now</span></div></div></div>`;
  h += '<div class="pr-vband">' + track('Health', p.health, p.healthDR) + track('Focus', p.focus, p.focusDR)
    + `<div class="pr-vt is-misc"><div class="pr-vms">`
    + `<div><div class="pr-vt-k">Karma</div><div class="pr-vm-v">${E(String(dash(p.karma)))}<span class="pr-vm-now"></span></div></div>`
    + `<div><div class="pr-vt-k">Initiative</div><div class="pr-vm-v">${E(mmrSigned(p.init))}</div>`
    + (p.initEdge ? '<div class="pr-vt-s">with an edge</div>' : '') + '</div></div>'
    + (mmrSpeedText(p) ? `<div class="pr-vsp"><span class="pr-vt-k">Speed</span> ${E(mmrSpeedText(p).replace(/, /g, ' · '))}</div>` : '')
    + '</div></div></div>';
  const bg = [['Real name', p.realName], ['Origin', p.origin], ['Occupation', p.occupation],
    ['Size', p.size], ['Teams', p.teams], ['Base', p.base]].filter(r => r[1]);
  if (bg.length) h += '<div class="pr-bg">' + bg.map(r => `<div><span class="pr-id-l">${E(r[0])}</span>${E(String(r[1]))}</div>`).join('') + '</div>';
  return h;
}
function mmrSheetPrintEntries(ch, p, only) {
  const E = (typeof prE === 'function') ? prE : (s => esc(String(s)));
  let h = '';

  // Each entry is its own .pr-blk, flowing through the two columns the print
  // stylesheet already sets. Wrapping Powers in ONE block instead made it span the
  // page, and an 8pt rule set across a letter sheet is a line you read by moving your
  // head. The headings are break-after:avoid, so a set never ends a column alone.
  const entry = (name, note, facts, effect) =>
    `<div class="pr-blk"><span class="pr-nm">${E(name)}</span>`
    + (note ? ` <span class="pr-q">(${E(note)})</span>` : '')
    + (facts ? `<div class="pr-sub"><b>${E(facts)}</b></div>` : '')
    + (effect ? `<div class="pr-sub">${E(effect)}</div>` : '') + '</div>';
  const head = t => `<div class="pr-blk-t">${E(t)}</div>`;
  const defs = (names, lookup) => (names || []).map(raw => {
    const r = lookup(raw), u = r.rule || {};
    return entry(r.name, r.note, '', u.effect || '');
  }).join('');

  const groups = mmrPowerGroups(p);
  if (groups.length) {
    h += head('Powers');
    groups.forEach(g => {
      h += head(mmrSetLabel(g.set));
      g.names.forEach(n => {
        const r = mmrPowerRule(n), u = r.rule || {};
        const facts = [u.action, u.duration, u.cost ? 'Cost ' + u.cost : '',
          u.range ? 'Range ' + u.range : '', u.prereqs && u.prereqs.length ? 'Needs ' + u.prereqs.join(', ') : '']
          .filter(Boolean).join(' · ');
        h += entry(r.name, r.note, facts, u.effect || '');
      });
    });
  }
  (p.items || []).forEach(it => {
    h += head(it.name + ' · ' + it.kind + ' · ' + mmrItemValueLine(it, p) + (it.held === 'borrowed' ? ' · borrowed' : '') + (it.lost ? ' · LOST' : ''));
    (it.powers || []).forEach(n => {
      const r = mmrItemPowerRule(n), u = r.rule || {};
      h += entry(r.name, r.note, '', u.effect || '');
    });
    if (it.restrictions && it.restrictions.length) h += head('Restrictions') + defs(it.restrictions, mmrItemRule);
    if (it.traits && it.traits.length) h += head('Traits') + defs(it.traits, mmrTraitRule);
    if (it.tags && it.tags.length) h += head('Tags') + defs(it.tags, mmrTagRule);
    if (it.note && !only) h += entry('Note', '', '', it.note);
  });
  if (p.traits && p.traits.length) h += head('Traits') + defs(p.traits, mmrTraitRule);
  if (p.tags && p.tags.length) h += head('Tags') + defs(p.tags, mmrTagRule);
  // The rules alone stop here. An origin is a tag and a trait already listed above; the
  // rest is who the character is, not what they can do.
  if (only) return h.replace(/((?:<div class="pr-blk-t">[^<]*<\/div>)+)<div class="pr-blk">/g, '<div class="pr-blk">$1');
  const origins = mmrOriginParts(p.origin);
  if (origins.length) h += head(origins.length > 1 ? 'Origins' : 'Origin') + defs(origins, mmrOriginRule);
  if ((p.vehicles || []).length && typeof mmrRide === 'function') {
    h += head('Vehicles & starships') + p.vehicles.map(v => {
      const r = mmrRide(v.kind, v.name);
      const facts = r ? [mmrRideSpeed(v.kind, r), 'Health ' + r.health, r.size, r.passengers ? r.passengers + (String(r.passengers) === '1' ? ' passenger' : ' passengers') : '',
        (r.powers || []).join(', '), (r.traits || []).join(', ')].filter(Boolean).join(' · ') : '';
      return entry(v.name, v.note || '', facts, '');
    }).join('');
  }
  const later = mmrProfileNotes(p.id || ch.profile);
  if (later.length) h += head('From later books') + later.map(x => entry(x.title, '', (MMR_BOOKS[x.book] || MMR_BOOKS.core).short + ' p. ' + x.page, x.text)).join('');
  if (p.history) h += head('History') + `<div class="pr-blk"><div class="pr-sub">${E(p.history)}</div></div>`;
  if (p.personality) h += head('Personality') + `<div class="pr-blk"><div class="pr-sub">${E(p.personality)}</div></div>`;
  // A heading belongs with what it heads. Columns do not honour break-after:avoid, so a
  // heading (or two: "Powers", then the set) moves inside the unbreakable block of its
  // first entry, and can no longer end a column with its entry at the top of the next.
  return h.replace(/((?:<div class="pr-blk-t">[^<]*<\/div>)+)<div class="pr-blk">/g, '<div class="pr-blk">$1');
}
