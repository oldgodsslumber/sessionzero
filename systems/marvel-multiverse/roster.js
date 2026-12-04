// systems/marvel-multiverse/roster.js — the official characters, in the app.
//
// MMR_PROFILES (profiles.js) ships with the pack, so every table has all of them with
// nothing to sync and nothing to pay for. They are read-only. "Add to table" copies one
// into the universe's roster, which is what syncs through Firebase; from there a Narrator
// can edit their own copy without touching the book's. "Play as Hero" copies one into a
// new save file. Both are plain copies: the book's row never changes under anybody.

const MMR_ABILITY_ORDER = [
  ['melee', 'Melee'], ['agility', 'Agility'], ['resilience', 'Resilience'],
  ['vigilance', 'Vigilance'], ['ego', 'Ego'], ['logic', 'Logic'],
];
const MMR_KIND_LABEL = { hero: 'Hero', villain: 'Villain', other: 'Other' };

function mmrProfile(id) { return MMR_PROFILES.filter(p => p.id === id)[0] || null; }

function mmrSigned(n) { return n > 0 ? '+' + n : String(n); }

function mmrSpeedText(p) {
  return Object.keys(p.speeds || {}).map(k => k[0].toUpperCase() + k.slice(1) + ' ' + p.speeds[k]).join(', ');
}
function mmrAbilityText(p) {
  return MMR_ABILITY_ORDER.map(([k, n]) => {
    const a = p.abilities[k];
    return n + ' ' + a.score + ' (Defense ' + a.def + ', Check ' + mmrSigned(a.check) + ')';
  }).join('; ');
}
function mmrDamageText(p) {
  return MMR_ABILITY_ORDER.filter(([k]) => p.damage[k]).map(([k, n]) => {
    const d = p.damage[k];
    return n + ' dMarvel × ' + d.mult + ' ' + (d.ability < 0 ? '− ' + (-d.ability) : '+ ' + d.ability);
  }).join('; ');
}
function mmrPowerGroups(p) {
  const out = [];
  (p.powers || []).forEach(x => {
    let g = out.filter(o => o.set === x.set)[0];
    if (!g) { g = { set: x.set, names: [] }; out.push(g); }
    g.names.push(x.name);
  });
  return out;
}
function mmrPowerText(p) {
  return mmrPowerGroups(p).map(g => g.set + ': ' + g.names.join(', ')).join('; ');
}
// An iconic item or battle suit as one line of a roster row, one line per item:
// "Captain America's Shield (Iconic Item, Power Value 1): Reduced Focus, Shield 1, ...; Restrictions: Carried, Flashy".
function mmrItemText(p) {
  // Borrowed and lost only ever appear on a player's own copy (items.js); the book's rows
  // carry neither, so a table's copy of a book character reads exactly as it always has.
  return (p.items || []).map(it => it.name + ' (' + it.kind + ', Power Value ' + it.value
    + (it.held === 'borrowed' ? ', borrowed' : '') + (it.lost ? ', LOST' : '') + '): ' + (it.powers || []).join(', ')
    + ((it.restrictions || []).length ? '; Restrictions: ' + it.restrictions.join(', ') : '')
    + ((it.traits || []).length ? '; Traits: ' + it.traits.join(', ') : '')
    + ((it.tags || []).length ? '; Tags: ' + it.tags.join(', ') : '')
    + (it.note ? '; Note: ' + it.note : '')).join('\n');
}

// ─── the copy a table keeps ──────────────────────────────────────────────────
// Flat strings and numbers, so it is editable in the shell's builder, readable on a
// roster card and safe to sync: Firebase refuses `undefined` outright, and one such value
// wedges every later save.
// `profileId` is passed when the row is built from a sheet rather than from the book's
// own object — an owned sheet has no `id`, because it is nobody's catalogue row any
// more, and leaving `profile: undefined` on the row would both lose the provenance the
// Official tab reads ("on your table") and hand Firebase an `undefined`, which wedges
// every later save.
function mmrRosterRow(p, profileId) {
  const prof = profileId || p.id || '';
  if (p.rankX) return mmrRankXRow(p, prof);
  const row = {
    type: p.kind, name: p.name || '', rank: p.rank,
    health: p.health, healthDR: p.healthDR, focus: p.focus, focusDR: p.focusDR,
    karma: p.karma, init: mmrSigned(p.init) + (p.initEdge ? 'E' : ''),
    speed: mmrSpeedText(p), abilities: mmrAbilityText(p), damage: mmrDamageText(p),
    origin: p.origin, occupation: p.occupation, teams: p.teams, base: p.base,
    traits: p.traits.join(', '), tags: p.tags.join(', '), powers: mmrPowerText(p),
    history: p.history, personality: p.personality,
    notes: p.formNote || '',
  };
  if (prof) row.profile = prof;
  if (p.items && p.items.length) row.items = mmrItemText(p);   // only where there are any: never undefined
  return row;
}

// A Rank X being (Secret Wars) has no numbers, so its row has none either: every key here
// is a string, because an absent stat read as `p.health` would be the `undefined` that
// wedges every save. Rank is the letter, which the readout shows as "Rank X".
function mmrRankXRow(p, prof) {
  const row = {
    type: p.kind, name: p.name || '', rank: 'X',
    otherNames: p.otherNames || '', origin: p.origin || '', associates: p.associates || '', base: p.base || '',
    traits: p.traits.join(', '), tags: p.tags.join(', '), powers: mmrPowerText(p),
    limitations: (p.limitations || []).join(', '), narrativeItems: (p.narrativeItems || []).join(', '),
    history: p.history || '', behavior: p.behavior || '',
  };
  if (prof) row.profile = prof;
  return row;
}

function mmrAddProfileToTable(id) {
  const p = mmrProfile(id);
  if (!p) return;
  const row = mmrRosterRow(p);
  ensureId(row);
  S.npcs.push(row);
  save();
  renderNPCs();
}

// ─── the copy a player keeps ─────────────────────────────────────────────────
// mmrCharFromProfile lives in own.js: taking one of these as your own is a deep copy
// into a sheet the save owns, not a pointer back into the book. §5A.

// The roster row a played hero mirrors to. Its own name and id come from the mirror.
// Built from the EFFECTIVE sheet, so the table sees the armor they have on and the
// edits they have made, rather than the book's row they started from.
function mmrHeroRow(ch) {
  const p = (typeof mmrEffective === 'function') ? mmrEffective(ch) : null;
  if (!p) return null;
  const row = mmrRosterRow(p, ch.profile);
  delete row.type; delete row.name;
  return row;
}

function mmrPlayProfile(id) {
  const p = mmrProfile(id);
  // Rank X is the Narrator's alone: the book's narrative powers are "for use only by
  // characters controlled by the Narrator", and there is no sheet without numbers.
  if (!p || p.rankX) return;
  // The sheet a new table opens on is blank. Fill that in rather than leave an empty
  // save and an unnamed roster row behind.
  const cur = S.char;
  if (cur && !sysCharName(cur) && !cur.profile) {
    const char = mmrCharFromProfile(p);
    if (cur.heroId) char.heroId = cur.heroId;
    S.char = char;
    save();
    renderAll();
    showTab('hero');
    return;
  }
  if (!confirm('Start a new ' + lex('hero') + ' as ' + p.name + '?\n\nYour current one stays in its own save file.')) return;
  const u = currentUniverse();
  const st = packNewState();
  if (u) st.universeId = u.id;
  st.char = mmrCharFromProfile(p);
  const sid = createSave(st);
  if (!sid) return;
  loadSave(sid);
  renderAll();
  showTab('hero');
}

// The stat block, the sheet and the printed page all live in sheet.js now: what the
// pack shows OF a character grew past what it does WITH one, and the two were sharing
// a file. This one keeps the book's rows, the copies a table makes of them, and the
// browser you pick one from.

let _mmrOfficialQuery = '', _mmrOfficialKind = '', _mmrOfficialBook = '', _mmrOfficialOpen = {};

function mmrOfficialMatches() {
  // Folds the curly apostrophe a phone types; a profile's suits count as its names, so
  // "iron man" finds the Avengers Expansion's Tony Stark, who is out of the armour.
  const fold = t => String(t || '').toLowerCase().replace(/[‘’ʼ]/g, "'");
  const q = fold(_mmrOfficialQuery.trim());
  const suits = p => typeof mmrProfileSuits === 'function' ? mmrProfileSuits(p.id).map(it => it.name).join(' ') : '';
  return MMR_PROFILES.filter(p => (!_mmrOfficialKind || p.kind === _mmrOfficialKind)
    && (!_mmrOfficialBook || (p.book || 'core') === _mmrOfficialBook)
    && (!q || fold(p.name + ' ' + (p.realName || p.otherNames || '') + ' ' + (p.teams || p.associates || '') + ' ' + suits(p)).indexOf(q) >= 0));
}

function mmrOfficialCardsHTML() {
  const list = mmrOfficialMatches();
  if (!list.length) return `<div class="tac text-muted" style="grid-column:1/-1;padding:20px 10px;font-size:12px">Nobody by that name.</div>`;
  return list.map(p => {
    const open = !!_mmrOfficialOpen[p.id];
    const onTable = S.npcs.some(n => n.profile === p.id);
    let h = `<div class="npc-card ${open ? 'open' : ''}">`;
    h += `<div class="npc-card-head" onclick="mmrToggleOfficial('${esc(p.id)}')"><div class="npc-card-main">`;
    h += `<div class="npc-card-name">${esc(p.name)}</div><div class="npc-card-chips">`;
    h += `<span class="npc-chip">Rank ${esc(String(p.rank))}</span><span class="npc-chip">${esc(MMR_KIND_LABEL[p.kind] || '')}</span>`;
    // Which book, but only for the expansions: 128 "Core" chips would be noise.
    if (p.book) h += `<span class="npc-chip">${esc(mmrBook(p).short)}</span>`;
    if (onTable) h += `<span class="npc-chip hero">On your table</span>`;
    h += `</div></div><div class="npc-caret">▶</div></div>`;
    if (open) {
      // An open card spans the shelf (see #mmr-official-list in shell.css), so the
      // block inside it gets the same room as the hero sheet rather than a 250px
      // column with a paragraph of rules text squeezed down it.
      h += `<div class="npc-card-body">${mmrStatBlockHTML(p, { wide: true })}<div class="npc-card-acts">`;
      h += `<button class="btn btn-gold btn-xs" onclick="mmrAddProfileToTable('${esc(p.id)}')">${onTable ? 'Add another' : 'Add to table'}</button>`;
      if (!p.rankX) h += `<button class="btn btn-secondary btn-xs" onclick="mmrPlayProfile('${esc(p.id)}')">Play as ${esc(lex('hero'))}</button>`;
      h += `</div></div>`;
    }
    return h + `</div>`;
  }).join('');
}

// The list repaints on its own, so typing in the search box keeps the caret.
function mmrRepaintOfficial() {
  const el = document.getElementById('mmr-official-list');
  if (el) el.innerHTML = mmrOfficialCardsHTML();
}
function mmrFilterOfficial(q) { _mmrOfficialQuery = q; mmrRepaintOfficial(); }
function mmrKindOfficial(k) { _mmrOfficialKind = k; mmrRepaintOfficial(); }
function mmrBookOfficial(b) { _mmrOfficialBook = b; mmrRepaintOfficial(); }
// ─── other printings of the same person ──────────────────────────────────────
// The books reprint people without saying so on the earlier card: the Avengers Expansion's
// Tony Stark is the Core Iron Man out of his armour, its Black Panther (T'Challa) is the
// Core's again, the Spider-Verse prints four more Otto Octaviuses. Same real name (two words
// or more, not "Unknown") or the same full name is the same person.
let _mmrPrintings = null;
function mmrPrintingKey(s) {
  return String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z' ]/g, '').replace(/'/g, '').replace(/\s+/g, ' ').trim();
}
function mmrPrintings(id) {
  if (!_mmrPrintings) {
    _mmrPrintings = {};
    const groups = {};
    const join = (k, p) => { (groups[k] = groups[k] || []).push(p); };
    MMR_PROFILES.forEach(p => {
      const r = mmrPrintingKey(p.realName);
      if (r.split(' ').length >= 2 && !/^(unknown|none|varies|not applicable)$/.test(r)) join('r:' + r, p);
      join('n:' + String(p.name || '').toLowerCase().trim(), p);
    });
    Object.keys(groups).forEach(k => {
      const g = groups[k];
      if (g.length < 2) return;
      g.forEach(p => {
        const list = _mmrPrintings[p.id] = _mmrPrintings[p.id] || [];
        g.forEach(o => { if (o.id !== p.id && list.indexOf(o) < 0) list.push(o); });
      });
    });
  }
  return (_mmrPrintings[id] || []).slice().sort((a, b) => (Object.keys(MMR_BOOKS).indexOf(a.book || 'core') - Object.keys(MMR_BOOKS).indexOf(b.book || 'core')) || a.name.localeCompare(b.name));
}
function mmrPrintingsHTML(id) {
  const list = mmrPrintings(id);
  if (!list.length) return '';
  return '<div class="mmr-item-chips">' + list.map(o => `<button class="btn btn-secondary btn-xs" data-n="${esc(o.id)}" onclick="mmrOfficialShow(this.dataset.n)"`
    + ` title="Open it on the Official tab">${esc(o.name)} · ${esc(mmrBook(o).short)} p.&nbsp;${esc(String(o.page))}</button>`).join('') + '</div>';
}
// Open one profile on the Official tab, found by its own name.
function mmrOfficialShow(id) {
  const p = mmrProfile(id);
  if (!p) return;
  _mmrOfficialQuery = p.name; _mmrOfficialKind = ''; _mmrOfficialBook = '';
  _mmrOfficialOpen[id] = true;
  if (typeof showTab === 'function') showTab('npcs');
  _npcTab = 'official';
  renderNPCs();
}
function mmrToggleOfficial(id) { _mmrOfficialOpen[id] = !_mmrOfficialOpen[id]; mmrRepaintOfficial(); }

function mmrOfficialPanelHTML() {
  const opt = (v, t) => `<option value="${v}"${_mmrOfficialKind === v ? ' selected' : ''}>${t}</option>`;
  mmrApplyRulesPref();
  // The books on the shelf, named from the rows themselves so a new expansion needs no edit here.
  const books = ['core', ...new Set(MMR_PROFILES.map(p => p.book).filter(Boolean))];
  const bookOpt = b => `<option value="${b}"${_mmrOfficialBook === b ? ' selected' : ''}>${esc(MMR_BOOKS[b] ? MMR_BOOKS[b].short : b)}</option>`;
  const longs = books.map(b => 'the ' + ((MMR_BOOKS[b] || {}).long || b));
  const shelf = longs.length > 1 ? longs.slice(0, -1).join(', ') + ' and ' + longs[longs.length - 1] : longs[0];
  let h = `<div style="font-size:11px;color:var(--muted);margin:-6px 0 8px">Every profile in ${esc(shelf)}. `
    + `Add one to your table to run or edit your own copy, or play one as your ${esc(lex('hero'))}.</div>`;
  h += `<div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap">`;
  h += `<input style="flex:1 1 180px;min-width:140px" placeholder="Search ${MMR_PROFILES.length} characters" value="${esc(_mmrOfficialQuery)}" oninput="mmrFilterOfficial(this.value)">`;
  // width:auto and no grow: a <select> inherits width:100% from the shell's form
  // styles, so left to itself it took a whole row and pushed the filters into a stack
  // of full-width bars.
  h += `<select style="flex:0 0 auto;width:auto" onchange="mmrKindOfficial(this.value)">${opt('', 'Everyone')}${opt('hero', 'Heroes')}${opt('villain', 'Villains')}${opt('other', 'Others')}</select>`;
  if (books.length > 1) h += `<select style="flex:0 0 auto;width:auto" onchange="mmrBookOfficial(this.value)"><option value="">All books</option>${books.map(bookOpt).join('')}</select>`;
  h += mmrRulesBtnHTML() + `</div>`;
  h += `<div class="npc-grid" id="mmr-official-list">${mmrOfficialCardsHTML()}</div>`;
  return h;
}
