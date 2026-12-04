// systems/marvel-multiverse/shelf.js — the books' things, beside the books' people.
//
// The Cast tab's Official shelf is every printed character. These are the two shelves next
// to it: every printed iconic item and battle suit (rules.js MMR_ITEMS), and every vehicle
// and starship (MMR_VEHICLES, and the Secret Wars starship profiles). Like the characters,
// they ship with the pack, are read-only, and are copied out rather than pointed at:
//   - "Give to my hero" copies an item or vehicle onto the sheet you own, to change as you like;
//   - "Add to table" puts a vehicle or starship in the table's roster as an Other, so the
//     Narrator can track its Health like anyone else's;
//   - "Copy as text" is the item's roster line, for a Narrator character's Items box.

let _mmrShelfQ = { items: '', vehicles: '' }, _mmrShelfKind = { items: '', vehicles: '' }, _mmrShelfOpen = {};

// ─── vehicles and starships, as one list ─────────────────────────────────────
function mmrStarships() {
  const s = typeof MMR_RULE_SECTIONS !== 'undefined' && MMR_RULE_SECTIONS.starships;
  return ((s && s.hqProfiles) || []).map(h => Object.assign({ book: s.book, page: s.page }, h));
}
function mmrStarship(name) { return mmrStarships().filter(h => h.name === name)[0] || null; }
function mmrVehicle(name) {
  const V = typeof MMR_VEHICLES === 'undefined' ? {} : MMR_VEHICLES;
  return V[name] ? Object.assign({ name: name }, V[name]) : null;
}
function mmrRide(kind, name) { return kind === 'starship' ? mmrStarship(name) : mmrVehicle(name); }
function mmrRides() {
  const V = typeof MMR_VEHICLES === 'undefined' ? {} : MMR_VEHICLES;
  return Object.keys(V).map(n => ({ kind: 'vehicle', name: n, row: mmrVehicle(n) }))
    .concat(mmrStarships().map(h => ({ kind: 'starship', name: h.name, row: h })))
    .sort((a, b) => a.name.localeCompare(b.name));
}
function mmrRideSpeed(kind, r) {
  if (kind === 'starship') return 'Flight ' + (r.flight || (r.traits || []).some(t => /^Star Drive/.test(t)) ? (r.flight || 36) : 24);
  if (r.speeds) return Object.keys(r.speeds).map(k => k + ' ' + r.speeds[k]).join(', ');
  return (r.mode || 'Speed') + ' ' + r.speed;
}
function mmrHqRule(table, raw) {
  const m = /^(.*?)\s*×\s*(\d+)$/.exec(String(raw || ''));
  const r = mmrRuleFor(table, m ? m[1] : raw);
  if (m && r) r.note = [r.note, 'taken ' + m[2] + ' times'
    + (r.rule && r.rule.maxTimes && +m[2] > r.rule.maxTimes ? ', more than the ' + r.rule.maxTimes + ' the rules allow' : '')].filter(Boolean).join('; ');
  if (r && r.rule && r.rule.downtime) r.rule = Object.assign({}, r.rule, { effect: r.rule.effect + '\n\nDowntime: ' + r.rule.downtime });
  return r;
}
function mmrHqTraitRule(n) { return mmrHqRule(typeof MMR_HQ_TRAITS === 'undefined' ? null : MMR_HQ_TRAITS, n); }
function mmrHqTagRule(n) { return mmrHqRule(typeof MMR_HQ_TAGS === 'undefined' ? null : MMR_HQ_TAGS, n); }

// The stat block of one vehicle or starship: the numbers, then each power, trait and tag with
// its rule, the way a character's are.
function mmrRideHTML(kind, r) {
  if (!r) return '';
  const chip = (k, v) => (v === undefined || v === null || v === '' ? '' : mmrChip(k, v));
  let h = `<div class="mmr-chips">`
    + (kind === 'starship' ? chip('Team rank', r.teamRank) : '')
    + chip('Speed', mmrRideSpeed(kind, r)) + chip('Health', r.health) + chip('DR', r.dr)
    + chip('Size', r.size) + chip('Passengers', r.passengers) + (r.vtol ? mmrChip('', 'VTOL') : '')
    + (r.page ? `<span class="mmr-chip">${esc(mmrBook(r).short)} p.&nbsp;${esc(String(r.page))}</span>` : '')
    + `</div>`;
  const sub = t => `<div class="label" style="margin:10px 0 4px">${esc(t)}</div>`;
  if (r.powers && r.powers.length) h += sub('Powers') + `<div class="mmr-pow-grid">${r.powers.map(n => mmrPowerCardHTML(n)).join('')}</div>`;
  if (r.weapons && r.weapons.length) h += sub('Weapons') + `<ul class="mmr-delta">${r.weapons.map(w => `<li>${esc(w)}</li>`).join('')}</ul>`;
  if (kind === 'starship') {
    if (r.traits && r.traits.length) h += sub('Traits') + mmrLabelListHTML(r.traits, mmrHqTraitRule);
    if (r.tags && r.tags.length) h += sub('Tags') + mmrLabelListHTML(r.tags, mmrHqTagRule);
  }
  if (r.notes && r.notes.length) h += sub('Notes') + `<ul class="mmr-delta">${r.notes.map(w => `<li>${esc(w)}</li>`).join('')}</ul>`;
  return h;
}

// ─── the shelves ─────────────────────────────────────────────────────────────
function mmrShelfCard(key, title, chips, body, acts) {
  const open = !!_mmrShelfOpen[key];
  let h = `<div class="npc-card ${open ? 'open' : ''}">`;
  h += `<div class="npc-card-head" data-k="${esc(key)}" onclick="mmrShelfToggle(this.dataset.k)"><div class="npc-card-main">`;
  h += `<div class="npc-card-name">${esc(title)}</div><div class="npc-card-chips">${chips.filter(Boolean).map(c => `<span class="npc-chip">${esc(c)}</span>`).join('')}</div>`;
  h += `</div><div class="npc-caret">▶</div></div>`;
  if (open) h += `<div class="npc-card-body"><div class="mmr-sheet"><section class="card mmr-card mmr-wide">${body()}</section></div><div class="npc-card-acts">${acts()}</div></div>`;
  return h + '</div>';
}
function mmrShelfToggle(k) { _mmrShelfOpen[k] = !_mmrShelfOpen[k]; mmrShelfRepaint(); }
function mmrShelfFilter(which, q) { _mmrShelfQ[which] = q; mmrShelfRepaint(); }
function mmrShelfKind(which, k) { _mmrShelfKind[which] = k; mmrShelfRepaint(); }
function mmrShelfRepaint() {
  const a = document.getElementById('mmr-shelf-items');
  if (a) a.innerHTML = mmrItemShelfCardsHTML();
  const b = document.getElementById('mmr-shelf-vehicles');
  if (b) b.innerHTML = mmrRideShelfCardsHTML();
}
function mmrShelfHeadHTML(which, n, what, kinds) {
  const cur = _mmrShelfKind[which];
  mmrApplyRulesPref();
  return `<div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap">`
    + `<input style="flex:1 1 180px;min-width:140px" placeholder="Search ${n} ${esc(what)}" value="${esc(_mmrShelfQ[which])}" oninput="mmrShelfFilter('${which}',this.value)">`
    + `<select style="flex:0 0 auto;width:auto" onchange="mmrShelfKind('${which}',this.value)">`
    + kinds.map(k => `<option value="${k[0]}"${cur === k[0] ? ' selected' : ''}>${esc(k[1])}</option>`).join('') + `</select>`
    + mmrRulesBtnHTML() + `</div>`;
}
function mmrOwnedHere() { return !!(S && S.char && typeof mmrOwnSheet === 'function' && mmrOwnSheet(S.char)); }
function mmrHeroName() { return (S && S.char && sysCharName(S.char)) || 'your ' + lex('hero').toLowerCase(); }
// Search text folds case and the curly apostrophe a phone types ("Thor’s").
function mmrFold(t) { return String(t || '').toLowerCase().replace(/[\u2018\u2019\u02bc]/g, "'"); }
// Why a Give button is missing, said where the button would be.
function mmrGiveHintHTML() {
  return mmrOwnedHere() ? '' : `<div class="mmr-hint">To give one to a ${esc(lex('hero').toLowerCase())}, open an Official character and Play as ${esc(lex('hero'))}: the copy you own can take items and vehicles.</div>`;
}
const MMR_SHELF_NONE = `<div class="tac text-muted" style="grid-column:1/-1;padding:20px 10px;font-size:12px">Nothing matches that search.</div>`;

function mmrItemShelfHTML() {
  const n = Object.keys(mmrItemCatalog()).length;
  return `<div style="font-size:11px;color:var(--muted);margin:-6px 0 8px">Every iconic item and battle suit the Avengers and Secret Wars `
    + `Expansions print, with its Power Value worked out. Give one to your ${esc(lex('hero'))} to own or change it, or copy it as text for a ${esc(lex('npc'))}.</div>`
    + mmrGiveHintHTML()
    + mmrShelfHeadHTML('items', n, 'items', [['', 'Everything'], ['Iconic Item', 'Iconic items'], ['Battle Suit', 'Battle suits']])
    + `<div class="mmr-hint" id="mmr-shelf-msg" aria-live="polite"></div>`
    + `<div class="npc-grid mmr-shelf" id="mmr-shelf-items">${mmrItemShelfCardsHTML()}</div>`;
}
function mmrItemShelfCardsHTML() {
  const C = mmrItemCatalog(), q = mmrFold(_mmrShelfQ.items.trim()), k = _mmrShelfKind.items;
  const names = Object.keys(C).sort((a, b) => a.localeCompare(b)).filter(n => (!k || C[n].kind === k)
    && (!q || mmrFold(n + ' ' + (C[n].about || '') + ' ' + (C[n].powers || []).join(' ')).indexOf(q) >= 0));
  if (!names.length) return MMR_SHELF_NONE;
  const mine = mmrOwnedHere(), who = esc(mmrHeroName());
  const base = mine ? mmrOwnSheet(S.char) : null;
  const has = n => !!(base && (base.items || []).some(x => x && x.name === n));
  return names.map(n => {
    const it = mmrCatalogItem(n);
    return mmrShelfCard('item:' + n, n, [it.kind, 'Power Value ' + it.value, mmrBook(it).short, has(n) ? 'On ' + mmrHeroName() : ''], () => {
      const v = mmrItemValue(it);
      let h = it.about ? `<div class="mmr-prose" style="margin-bottom:8px">${esc(it.about)}</div>` : '';
      if (it.sameAs) h += `<div class="mmr-hint">The same stats as ${esc(it.sameAs)}.</div>`;
      h += mmrItemReadHTML(Object.assign({}, it, { note: it.note || '' }), {});
      h += `<div class="mmr-hint">Its powers come to ${v.picks} pick${v.picks === 1 ? '' : 's'}, less ${v.restrictions} restriction${v.restrictions === 1 ? '' : 's'}: ${v.value}.`
        + (v.value !== it.value ? ` The book prints ${esc(String(it.value))}; the sheet keeps the book's number and shows both.` : '')
        + ((it.cheaper || []).length ? ' ' + it.cheaper.map(c => esc(c.who) + ' pays ' + c.value + ' (' + esc(c.why) + ')').join('; ') + '.' : '')
        + `</div>`;
      if (it.wearer) h += `<div class="mmr-hint">In it, ${esc(it.wearer.who)} is Rank ${it.wearer.rank}: `
        + MMR_ABILITY_ORDER.map(([k2, n2]) => n2 + ' ' + it.wearer.abilities[k2]).join(', ')
        + ((it.wearer.traits || []).length ? '; traits ' + esc(it.wearer.traits.join(', ')) : '') + '.</div>';
      return h;
    }, () => {
      let a = '';
      if (mine) a += `<button class="btn btn-gold btn-xs" data-n="${esc(n)}" onclick="mmrShelfGiveItem(this.dataset.n)">${has(n) ? 'Give another to' : 'Give to'} ${who}</button>`;
      if (mine && it.kind === 'Battle Suit') a += `<button class="btn btn-secondary btn-xs" data-n="${esc(n)}" onclick="mmrShelfWearSuit(this.dataset.n)">Wear as a loadout</button>`;
      a += `<button class="btn btn-secondary btn-xs" data-n="${esc(n)}" onclick="mmrShelfCopyItem(this.dataset.n)" title="The line a ${esc(lex('npc'))}'s Items box takes">Copy as text</button>`;
      return a;
    });
  }).join('');
}
function mmrShelfGiveItem(name) { mmrItemAdd(name); mmrShelfRepaint(); mmrShelfToast('Added ' + name + ' to ' + mmrHeroName() + '. It is on the ' + lex('hero') + ' tab.'); }
function mmrShelfWearSuit(name) { mmrItemWearFromCatalog(name); mmrShelfRepaint(); mmrShelfToast(name + ' is a loadout on ' + mmrHeroName() + ', and it is on'); }
function mmrShelfCopyItem(name) {
  const it = mmrCatalogItem(name);
  if (!it) return;
  const text = mmrItemText({ items: [Object.assign({}, it, { note: '' })] });  // the book's note is about its own character
  const done = () => mmrShelfToast('Copied: paste it into a ' + lex('npc') + '\'s Items box');
  try { navigator.clipboard.writeText(text).then(done, () => prompt('Copy this line', text)); } catch (e) { prompt('Copy this line', text); }
}
// Said twice on purpose: a flash that fades, and a line on the shelf that stays, so a
// player who looked away does not press Give again "because nothing happened".
function mmrShelfToast(msg) {
  if (typeof flashNote === 'function') flashNote(msg);
  const el = document.getElementById('mmr-shelf-msg');
  if (el) el.textContent = msg;
}

function mmrVehicleShelfHTML() {
  return `<div style="font-size:11px;color:var(--muted);margin:-6px 0 8px">Every vehicle and starship the books print. Add one to your table (it goes under `
    + `Others) to keep its stats at hand, or give it to your ${esc(lex('hero'))}.</div>`
    + mmrGiveHintHTML()
    + mmrShelfHeadHTML('vehicles', mmrRides().length, 'vehicles and starships', [['', 'Everything'], ['vehicle', 'Vehicles'], ['starship', 'Starships']])
    + `<div class="mmr-hint" id="mmr-shelf-msg"></div>`
    + `<div class="npc-grid mmr-shelf" id="mmr-shelf-vehicles">${mmrRideShelfCardsHTML()}</div>`;
}
function mmrRideShelfCardsHTML() {
  const q = mmrFold(_mmrShelfQ.vehicles.trim()), k = _mmrShelfKind.vehicles;
  const words = x => mmrFold([x.name, x.kind, x.row.book ? mmrBook(x.row).short : 'Core', (x.row.powers || []).join(' '),
    (x.row.traits || []).join(' '), (x.row.tags || []).join(' '), x.row.vtol ? 'vtol' : ''].join(' '));
  const list = mmrRides().filter(x => (!k || x.kind === k) && (!q || words(x).indexOf(q) >= 0));
  if (!list.length) return MMR_SHELF_NONE;
  const mine = mmrOwnedHere(), who = esc(mmrHeroName());
  return list.map(x => {
    const r = x.row;
    const onTable = S.npcs.some(n => n[x.kind] === x.name);
    return mmrShelfCard(x.kind + ':' + x.name, x.name,
      [x.kind === 'starship' ? 'Starship' : 'Vehicle', 'Health ' + r.health, r.book ? mmrBook(r).short : 'Core', onTable ? 'On your table' : ''],
      () => mmrRideHTML(x.kind, r),
      () => `<button class="btn btn-gold btn-xs" data-k="${x.kind}" data-n="${esc(x.name)}" onclick="mmrRideToTable(this.dataset.k,this.dataset.n)">${onTable ? 'Add another' : 'Add to table'}</button>`
        + (mine ? `<button class="btn btn-secondary btn-xs" data-k="${x.kind}" data-n="${esc(x.name)}" onclick="mmrRideGive(this.dataset.k,this.dataset.n)">Give to ${who}</button>` : ''));
  }).join('');
}

// ─── on the table ────────────────────────────────────────────────────────────
// An Other in the roster, flat text like every row: its Health and Damage Reduction, its
// speed, a line of notes, and `vehicle` / `starship` naming the book's row so the card can
// show the whole stat block (powers, weapons, traits, tags) under the fields. A starship's
// details follow the team's rank, which Marvel keeps nowhere, so the book's team rank goes
// in the notes rather than in Rank, where it would read as the ship's own.
// Never an undefined (Firebase).
function mmrRideRow(kind, r) {
  const row = {
    type: 'other', name: r.name, health: Number(r.health) || 0, speed: mmrRideSpeed(kind, r),
    notes: (kind === 'starship' ? 'Starship' : 'Vehicle') + (r.page ? ' (' + mmrBook(r).long + ' p. ' + r.page + ')' : '')
      + (r.size ? '. Size ' + r.size : '') + (r.passengers ? ', ' + r.passengers + (String(r.passengers) === '1' ? ' passenger' : ' passengers') : '') + (r.vtol ? ', VTOL' : '') + '.',
  };
  row[kind] = r.name;
  if (kind === 'starship') {
    row.notes += ' Built for a Rank ' + (r.teamRank || 1) + ' team.';
    row.hqTraits = (r.traits || []).join(', ');
    row.hqTags = (r.tags || []).join(', ');
  } else if (r.dr) {
    // "-4/-4" is Health / Focus; a lone "-2" is Health.
    const dr = String(r.dr).split('/').map(x => Number(String(x).trim()) || 0);
    row.healthDR = dr[0];
    if (dr.length > 1) row.focusDR = dr[1];
  }
  return row;
}
function mmrRideToTable(kind, name) {
  const r = mmrRide(kind, name);
  if (!r) return;
  const row = mmrRideRow(kind, r);
  ensureId(row);
  S.npcs.push(row);
  save();
  renderNPCs();
  mmrShelfToast('Added ' + name + ' to your table, under Others.');
}
// What a table's copy shows under its fields: the book's whole block, by name.
function mmrRideRulesHTML(n) {
  const kind = n && n.starship ? 'starship' : n && n.vehicle ? 'vehicle' : '';
  if (!kind) return '';
  let r = mmrRide(kind, n[kind]);
  if (!r) return '';
  // The row's own traits and tags, as the Narrator has edited them, not the book's list.
  if (kind === 'starship' && (n.hqTraits !== undefined || n.hqTags !== undefined)) {
    const split = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
    r = Object.assign({}, r, { traits: split(n.hqTraits), tags: split(n.hqTags) });
  }
  return `<div class="label mb-1" style="margin-top:10px">${kind === 'starship' ? 'Starship' : 'Vehicle'}: ${esc(r.name)}</div>${mmrRideHTML(kind, r)}`;
}

// ─── on a hero you own ───────────────────────────────────────────────────────
// sheet.vehicles: [{id, kind, name, note}]. The stats come from the book by name, so a
// vehicle on a sheet is a line, not a copy; the note is the player's own ("Cap's bike,
// with the sidecar"). A name the books do not print just shows as itself.
function mmrRideGive(kind, name) {
  const ch = S && S.char;
  const base = mmrOwnSheet(ch);
  if (!base) return;
  base.vehicles = base.vehicles || [];
  base.vehicles.push({ id: mmrItemId(), kind: kind === 'starship' ? 'starship' : 'vehicle', name: String(name), note: '' });
  save();
  mmrShelfToast('Gave ' + name + ' to ' + mmrHeroName() + '. It is on the ' + lex('hero') + ' tab.');
  if (typeof renderHero === 'function') renderHero();
}
function mmrRideAddFrom() {
  const el = document.getElementById('mmr-add-ride');
  const v = el ? el.value.trim() : '';
  if (!v) return;
  const hit = mmrRides().filter(x => x.name.toLowerCase() === v.toLowerCase())[0];
  mmrRideGive(hit ? hit.kind : 'vehicle', hit ? hit.name : v);
}
function mmrRideRemove(id) {
  const base = mmrOwnSheet(S && S.char);
  if (!base) return;
  base.vehicles = (base.vehicles || []).filter(v => v.id !== id);
  save();
  renderHero();
}
function mmrRideNote(id, text) {
  const base = mmrOwnSheet(S && S.char);
  const v = base && (base.vehicles || []).filter(x => x.id === id)[0];
  if (!v) return;
  v.note = String(text === undefined || text === null ? '' : text);
  save();
}
function mmrRidesCardHTML(p, ed) {
  const list = (p && p.vehicles) || [];
  if (!list.length && !ed) return '';
  let h = '';
  list.forEach(v => {
    const r = mmrRide(v.kind, v.name);
    h += `<div class="mmr-set"><div class="mmr-set-h"><span class="mmr-set-n">${esc(v.name)}</span>`
      + `<span class="mmr-chip">${v.kind === 'starship' ? 'Starship' : 'Vehicle'}</span>`
      + (ed ? `<button class="btn btn-secondary btn-xs mmr-rm" data-i="${esc(v.id)}" onclick="mmrRideRemove(this.dataset.i)" title="Remove ${esc(v.name)}">✕</button>` : '')
      + `</div>`;
    if (ed) h += `<input class="mmr-in" value="${esc(v.note || '')}" placeholder="A note: whose it is, what's been changed" data-i="${esc(v.id)}" oninput="mmrRideNote(this.dataset.i,this.value)">`;
    else if (v.note) h += `<div class="mmr-pow-note">${esc(v.note)}</div>`;
    h += r ? mmrRideHTML(v.kind, r) : `<div class="mmr-hint">Not a vehicle the books print, so there are no stats to show.</div>`;
    h += '</div>';
  });
  if (ed) {
    h += `<div class="mmr-add"><input id="mmr-add-ride" list="mmr-dl-rides" placeholder="Add a vehicle or starship…"`
      + ` onkeydown="if(event.key==='Enter'){event.preventDefault();mmrRideAddFrom()}">`
      + `<button class="btn btn-gold btn-xs" onclick="mmrRideAddFrom()">Add</button></div>`
      + mmrDataList('mmr-dl-rides', mmrRides().map(x => x.name));
  }
  return h;
}
