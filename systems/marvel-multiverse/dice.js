// systems/marvel-multiverse/dice.js — d616 (PLAN.md §6).
//
// Two d6 and the Marvel die, whose 1 is an M and counts as 6. Add an ability, compare with
// a target number. Everything here follows Core ch. 2 (pp. 12-16) and the combat chapter
// (pp. 27, 34-36); the page numbers are beside each rule below.
//
// The shell's roller (core/dice.js) owns the six surfaces a roll can be made from. This
// file gives it what only this game knows: what there is to roll (read off the EFFECTIVE
// sheet, so a worn suit rolls the suit's numbers), the fields a roll needs (a target
// number, whose defense, damage reduction), how the dice resolve, and the result card,
// which is where an edge is spent: you tap the die you want to reroll.

// Net edges and troubles. They cancel one for one, so one number says it all (p. 16).
const MMR_ADV = [
  { v: 2, n: 'Double edge' }, { v: 1, n: 'Edge' }, { v: 0, n: 'No edge or trouble' },
  { v: -1, n: 'Trouble' }, { v: -2, n: 'Double trouble' },
];
// What the Narrator calls a task, and what that does to its target number (p. 13).
const MMR_TN_ADJ = [
  ['Trivial', -6], ['Easy', -4], ['Routine', -2], ['Challenging', 0],
  ['Difficult', 2], ['Ridiculous', 4], ['Absurd', 6],
];
const MMR_DEGREES = {
  fail: { id: 'fail', name: 'Failure', color: 'var(--red)' },
  success: { id: 'success', name: 'Success', color: 'var(--green)' },
  ffail: { id: 'ffail', name: 'Fantastic failure', color: 'var(--yellow)',
    desc: 'It fails, but something good still happens. You suggest what; the Narrator approves it.' },
  fsuccess: { id: 'fsuccess', name: 'Fantastic success', color: 'var(--cyan)' },
  ultimate: { id: 'ultimate', name: 'Ultimate Fantastic success', color: 'var(--gold)',
    desc: '6 M 6: it succeeds whatever the target number, and any trouble is ignored.' },
  fantastic: { id: 'fantastic', name: 'Fantastic roll', color: 'var(--cyan)' },
  init: { id: 'init', name: 'Initiative', color: 'var(--text)' },
  bonus: { id: 'bonus', name: 'Fantastic: you act in the bonus round', color: 'var(--cyan)' },
};
const MMR_ABILITY_NAME = { melee: 'Melee', agility: 'Agility', resilience: 'Resilience', vigilance: 'Vigilance', ego: 'Ego', logic: 'Logic' };

// ─── the dice ────────────────────────────────────────────────────────────────
// A roll is three faces, [d6, Marvel, d6], kept as the faces that landed: the Marvel die's
// 1 is the M. A test fixes what lands next; nothing else ever does.
let _mmrFixed = [];
function mmrDiceFix(faces) { _mmrFixed = (faces || []).slice(); }
function mmrD6() { return _mmrFixed.length ? _mmrFixed.shift() : 1 + Math.floor(Math.random() * 6); }
function mmrDieVal(i, f) { return (i === 1 && f === 1) ? 6 : f; }
// Which of two faces is better. An M beats a 6 on its own die: it counts the same and is
// Fantastic besides, and "M is always the best die" (p. 16).
function mmrDieKey(i, f) { return (i === 1 && f === 1) ? 7 : f; }
function mmrDieText(i, f) { return (i === 1 && f === 1) ? 'M' : String(f); }
// The die trouble rerolls. Ties go to the leftmost, which only decides which of two equal
// numbers is picked up.
function mmrBestDie(dice) {
  let b = 0;
  for (let i = 1; i < 3; i++) if (mmrDieKey(i, dice[i]) > mmrDieKey(b, dice[b])) b = i;
  return b;
}
// One reroll. An edge keeps the better of the two, trouble the worse (pp. 16).
function mmrReroll(d, i, kind) {
  const was = d.dice[i], got = mmrD6();
  const better = mmrDieKey(i, got) > mmrDieKey(i, was);
  const kept = (kind === 'edge') === better ? got : was;
  d.dice[i] = kept;
  d.steps.push({ k: kind, i: i, was: was, got: got, kept: kept });
}

// Everything that follows from the three faces. Called again after every reroll, so the
// total, the outcome and the damage can never disagree with the dice on screen.
function mmrScore(d) {
  const v = d.dice.map((f, i) => mmrDieVal(i, f));
  d.sum = v[0] + v[1] + v[2];
  d.fantastic = d.dice[1] === 1;
  d.ultimate = d.fantastic && d.dice[0] === 6 && d.dice[2] === 6;
  d.marvel = d.fantastic ? 'M' : d.dice[1];
  d.total = d.sum + (d.value || 0) + (d.mod || 0);
  const tn = d.tn || 0;
  let deg;
  if (d.kind === 'init') deg = d.fantastic ? MMR_DEGREES.bonus : MMR_DEGREES.init;   // always succeeds (p. 27)
  else if (tn) {
    d.success = d.ultimate || d.total >= tn;
    deg = d.ultimate ? MMR_DEGREES.ultimate
      : d.success ? (d.fantastic ? MMR_DEGREES.fsuccess : MMR_DEGREES.success)
        : (d.fantastic ? MMR_DEGREES.ffail : MMR_DEGREES.fail);
  } else {
    delete d.success;
    deg = d.ultimate ? MMR_DEGREES.ultimate : d.fantastic ? MMR_DEGREES.fantastic : null;
  }
  if (deg) d.degree = deg; else delete d.degree;
  // Damage: the Marvel die times the multiplier, plus the ability, doubled on a Fantastic
  // success. Damage reduction comes off the multiplier first, and a multiplier under 1 is
  // no damage at all, not even the ability (pp. 34-35).
  if (d.dmg) {
    const x = d.dmg.mult - (d.dr || 0);
    d.dmg.die = v[1];
    d.dmg.x = x;
    d.dmg.none = x < 1;
    d.dmg.base = d.dmg.none ? 0 : v[1] * x + d.dmg.flat;
    d.dmg.amount = d.dmg.base * (d.fantastic ? 2 : 1);
  }
  // A recovery: the Marvel die times Rank, plus the ability, doubled on a Fantastic
  // success, as the book's own example works it (p. 36).
  if (d.rec) {
    d.rec.die = v[1];
    d.rec.base = v[1] * d.rec.rank + d.rec.flat;
    d.rec.amount = d.rec.base * (d.fantastic ? 2 : 1);
  }
  return d;
}

// The shell's resolver. `entry` is one of mmrRollEntries() or null for a bare d616; `tn`,
// `dr` and `vsName` come from this pack's own fields on the form.
function mmrResolve(o) {
  o = o || {};
  const e = o.entry || null;
  const adv = Math.max(-3, Math.min(3, Math.round(Number(o.adv) || 0)));
  const d = {
    dice: [mmrD6(), mmrD6(), mmrD6()], steps: [], kind: e ? e.kind : 'flat',
    value: e ? (Number(e.value) || 0) : 0, mod: Number(o.bonus) || 0, adv: adv,
    tn: (e && e.tn) ? e.tn : (e && e.kind === 'init' ? 0 : Math.max(0, Math.round(Number(o.tn) || 0))),
    dr: Math.max(0, Math.round(Number(o.dr) || 0)), edges: 0, karmaSpent: false,
  };
  if (e && e.abil) d.abil = e.abil;
  if (e && e.vs) d.vs = e.vs;
  if (o.vsName) d.vsName = String(o.vsName);
  if (e && e.dmg) d.dmg = { mult: Number(e.dmg.mult) || 0, flat: Number(e.dmg.flat) || 0, pool: e.dmg.pool || '' };
  if (e && e.power) { d.power = e.power; d.effect = e.effect || ''; if (e.page) d.page = e.page; }
  if (e && e.kind === 'recover') {
    // Costs a point of Karma, and no second point can be spent on the roll (p. 36).
    d.rec = { pool: e.pool, rank: Number(e.rank) || 0, flat: Number(e.flat) || 0 };
    d.karmaSpent = true;
    d.paid = mmrKarmaTake();
  }
  const ult = d.dice[0] === 6 && d.dice[1] === 1 && d.dice[2] === 6;
  if (adv < 0) {
    // 6 M 6 ignores trouble (p. 15). Otherwise each trouble rerolls whatever is best NOW,
    // which may be the same die again or a different one (p. 16).
    if (ult) d.ignored = -adv;
    else for (let n = 0; n < -adv; n++) mmrReroll(d, mmrBestDie(d.dice), 'trouble');
  } else if (adv > 0 && !ult) {
    // An edge is the player's to spend: which die, or none at all (p. 16). The result
    // card asks.
    d.edges = adv;
  }
  mmrScore(d);
  if (e) d.label = e.rollName || e.name;
  // Never an `undefined` in something the save keeps.
  return JSON.parse(JSON.stringify(d));
}

// ─── Karma ───────────────────────────────────────────────────────────────────
// What is left of it, kept beside the sheet and not on it: the sheet says how much a
// character HAS (their Rank, with the Heroic tag), this says how much is unspent tonight.
// Absent means full, so a character nobody has spent for carries nothing extra.
function mmrKarmaMax(ch) {
  const e = (typeof mmrEffective === 'function') ? mmrEffective(ch) : null;
  return e ? (Number(e.karma) || 0) : 0;
}
function mmrKarmaNow(ch) {
  const p = ch && ch.blocks && ch.blocks.pools;
  return (p && typeof p.karma === 'number') ? p.karma : mmrKarmaMax(ch);
}
function mmrKarmaWrite(n) {
  const ch = S.char;
  if (!ch || typeof mmrIsOwned !== 'function' || !mmrIsOwned(ch)) return false;
  ch.blocks = ch.blocks || {};
  ch.blocks.pools = ch.blocks.pools || {};
  if (n === null) delete ch.blocks.pools.karma;
  else ch.blocks.pools.karma = Math.max(0, Math.round(n));
  return true;
}
// Paint the number where it shows, without redrawing the sheet: a redraw would throw away
// the roll result sitting on it.
function mmrKarmaPaint() {
  const now = mmrKarmaNow(S.char);
  [].slice.call(document.querySelectorAll('[data-mmr-karma]')).forEach(el => { el.textContent = String(now); });
}
function mmrKarmaAdd(delta) {
  if (!mmrKarmaWrite(mmrKarmaNow(S.char) + delta)) return;
  save(); mmrKarmaPaint(); sysRefreshRoll();
}
// A decent night's sleep (p. 20).
function mmrKarmaReset() {
  if (!mmrKarmaWrite(null)) return;
  save(); mmrKarmaPaint(); sysRefreshRoll();
}
// One point, if there is one. No save here: the roll that asked saves.
function mmrKarmaTake() {
  const now = mmrKarmaNow(S.char);
  if (now < 1 || !mmrKarmaWrite(now - 1)) return false;
  if (typeof document !== 'undefined') mmrKarmaPaint();
  return true;
}

// ─── what a power's words ask you to roll ────────────────────────────────────
// "makes a ranged attack", "makes an Ego check against the target's Vigilance defense",
// "makes a close attack with an edge". About 145 of the powers say one of these. A close
// attack is Melee against Melee defense and a ranged one Agility against Agility defense
// (p. 30); anything else names its own. A roll against a defense is an attack and adds
// the ability score; the non-combat number is for "checks other than attacks".
// Null for a power with nothing to roll. The player can always roll something else.
function mmrPowerRoll(effect) {
  const t = String(effect || '').split('\n\n')[0];
  const AB = 'Melee|Agility|Resilience|Vigilance|Ego|Logic';
  const m = new RegExp('\\b(?:makes?|requires?) (?:an?|one|a single) (close|ranged|' + AB + ')(?: action)? (attack|check)', 'i').exec(t);
  if (!m) return null;
  const w = m[1].toLowerCase();
  const abil = w === 'close' ? 'melee' : w === 'ranged' ? 'agility' : w;
  // The rest of that sentence. "vs." ends in a full stop that does not end the sentence.
  let rest = t.slice(m.index + m[0].length).replace(/\bvs\./gi, 'vs');
  const stop = rest.search(/\.(\s|$)/);
  if (stop >= 0) rest = rest.slice(0, stop);
  const a = /^\s*with (a double edge|an edge|double trouble|trouble)/i.exec(rest);
  const adv = a ? ({ 'a double edge': 2, 'an edge': 1, 'double trouble': -2, 'trouble': -1 })[a[1].toLowerCase()] : 0;
  let vs = '';
  const v1 = new RegExp('\\b(' + AB + ")(?:'s)? defense", 'i').exec(rest)
    || new RegExp('\\b(?:against|vs|to) [^.]{0,40}?\\b(' + AB + ')\\b', 'i').exec(rest);
  if (v1) vs = v1[1].toLowerCase();
  else if (w === 'close' || (w === 'melee' && m[2].toLowerCase() === 'attack')) vs = 'melee';
  else if (w === 'ranged' || (w === 'agility' && m[2].toLowerCase() === 'attack')) vs = 'agility';
  const attack = m[2].toLowerCase() === 'attack' || !!vs;
  const damage = attack && /\bdamage\b/i.test(t);
  return {
    abil: abil, attack: attack, vs: vs, adv: adv, damage: damage,
    pool: /\bFocus damage\b/i.test(t) ? 'focus' : /\bHealth damage\b/i.test(t) ? 'health' : '',
  };
}

// ─── what there is to roll ───────────────────────────────────────────────────
function mmrRollRef(kind, name) { return kind + ':mmr:' + name; }
function mmrRollEntries(ch) {
  const eff = (typeof mmrEffective === 'function') ? mmrEffective(ch) : null;
  const out = [];
  if (!eff || eff.rankX) {
    // A hand-built character has only the six numbers in the shell's own grid.
    const g = ch && ch.blocks && ch.blocks.abilities;
    if (g) MMR_ABILITY_ORDER.forEach(([k, n]) => {
      const v = Number(g[k]) || 0;
      out.push({ ref: mmrRollRef('check', k), kind: 'check', name: n, note: mmrMod(v), value: v, abil: k, group: 'Abilities', rank: 0 });
    });
    return out;
  }
  const ab = eff.abilities || {}, dm = eff.damage || {};
  const score = k => Number((ab[k] || {}).score) || 0;
  const check = k => { const c = (ab[k] || {}).check; return (c === undefined || c === null || c === '') ? score(k) : Number(c) || 0; };
  const dmgOf = (k, pool) => {
    const d = dm[k];
    return d ? { mult: Number(d.mult) || 0, flat: Number(d.ability) || 0, pool: pool || '' }
      : { mult: Number(eff.rank) || 0, flat: score(k), pool: pool || '' };
  };
  MMR_ABILITY_ORDER.forEach(([k, n]) => {
    out.push({ ref: mmrRollRef('check', k), kind: 'check', name: n + ' check', note: mmrMod(check(k)),
      value: check(k), abil: k, group: 'Checks', rank: 0 });
  });
  // Close and ranged attacks always; the others where the sheet prints damage for them.
  const VS = { melee: 'melee', agility: 'agility' };
  const KIND = { melee: 'Close attack', agility: 'Ranged attack' };
  MMR_ABILITY_ORDER.forEach(([k, n]) => {
    if (!dm[k] && !VS[k]) return;
    const d = dmgOf(k, VS[k] ? 'health' : '');
    out.push({ ref: mmrRollRef('attack', k), kind: 'attack', name: KIND[k] || (n + ' attack'), rollName: (KIND[k] ? KIND[k] + ' (' + n + ')' : n + ' attack'),
      note: n + ' ' + mmrMod(score(k)) + ' · damage ×' + d.mult + ' ' + mmrMod(d.flat),
      value: score(k), abil: k, vs: VS[k] || '', dmg: d, group: 'Attacks', rank: 0 });
  });
  // Powers, the hero's own and the ones an item in hand grants.
  const seen = {};
  const power = (printed, lookup) => {
    const r = lookup(printed);
    if (!r || !r.rule || !r.rule.effect) return;
    const pr = mmrPowerRoll(r.rule.effect);
    if (!pr) return;
    const ref = mmrRollRef('power', printed);
    if (seen[ref]) return;
    seen[ref] = 1;
    const val = pr.attack ? score(pr.abil) : check(pr.abil);
    const e = {
      ref: ref, kind: 'power', name: r.name, power: r.name, effect: String(r.rule.effect).split('\n\n')[0],
      note: MMR_ABILITY_NAME[pr.abil] + ' ' + mmrMod(val) + (pr.vs ? ' vs ' + MMR_ABILITY_NAME[pr.vs] + ' defense' : ''),
      value: val, abil: pr.abil, vs: pr.vs, adv: pr.adv, group: 'Powers', rank: 0,
    };
    if (r.rule.page) e.page = r.rule.page;
    if (pr.damage) e.dmg = dmgOf(pr.abil, pr.pool);
    out.push(e);
  };
  (eff.powers || []).forEach(x => power(x.name, mmrPowerRule));
  (eff.items || []).filter(it => !it.lost).forEach(it => (it.powers || []).forEach(n => power(n, mmrItemPowerRule)));
  out.push({ ref: mmrRollRef('init', 'init'), kind: 'init', name: 'Initiative', note: mmrMod(Number(eff.init) || 0) + (eff.initEdge ? ' with an edge' : ''),
    value: Number(eff.init) || 0, adv: eff.initEdge ? 1 : 0, group: 'Combat', rank: 0 });
  [['health', 'Health', 'resilience'], ['focus', 'Focus', 'vigilance']].forEach(([pool, label, k]) => {
    out.push({ ref: mmrRollRef('recover', pool), kind: 'recover', name: 'Recover ' + label, rollName: label + ' recovery',
      note: 'spend 1 Karma · ' + MMR_ABILITY_NAME[k] + ' ' + mmrMod(check(k)) + ' vs 10',
      value: check(k), abil: k, tn: 10, pool: label, rank: Number(eff.rank) || 0, flat: score(k), group: 'Combat' });
  });
  return out;
}

// ─── the fields only this game has ───────────────────────────────────────────
// A defense number off a roster row. Rows are text, because text is what syncs, and it is
// the row's OWN text: a Narrator who edited their copy is rolled against their numbers.
function mmrNpcDefense(n, abil) {
  const name = MMR_ABILITY_NAME[abil];
  if (!n || !name) return null;
  const m = new RegExp(name + '\\s+-?\\d+\\s*\\(\\s*Defense\\s+(-?\\d+)', 'i').exec(String(n.abilities || ''));
  if (m) return Number(m[1]);
  const p = n.profile && typeof mmrProfile === 'function' ? mmrProfile(n.profile) : null;
  const a = p && p.abilities && p.abilities[abil];
  return a ? Number(a.def) : null;
}
function mmrDiceTargets(e) {
  if (!e || !e.vs || typeof S === 'undefined' || !S || !Array.isArray(S.npcs)) return [];
  const out = [];
  S.npcs.forEach((n, i) => {
    if (!n || (n.fromHero && S.char && n.heroId === S.char.heroId)) return;
    const def = mmrNpcDefense(n, e.vs);
    if (def === null || isNaN(def)) return;
    out.push({ i: i, name: String(n.name || 'Unnamed'), def: def });
  });
  return out;
}
function mmrDiceTnOptions(e) {
  const eff = (typeof mmrEffective === 'function' && typeof S !== 'undefined' && S) ? mmrEffective(S.char) : null;
  const mine = eff ? Number(eff.rank) : 0;
  let h = '<option value="">— typed in —</option><optgroup label="Challenging for…">';
  for (let r = 1; r <= 6; r++) h += `<option value="rank:${r}">Rank ${r}${r === mine ? ' (yours)' : ''}</option>`;
  h += '</optgroup>';
  const t = mmrDiceTargets(e);
  if (t.length) {
    h += `<optgroup label="${esc(MMR_ABILITY_NAME[e.vs])} defense of…">`;
    t.forEach(x => { h += `<option value="npc:${x.i}">${esc(x.name)} (${x.def})</option>`; });
    h += '</optgroup>';
  }
  return h;
}
function mmrDiceFormExtra(id, compact) {
  const sz = compact ? ' style="font-size:12px;padding:7px"' : '';
  const row = compact ? ' style="display:flex;gap:6px;margin-bottom:6px"' : ' class="grid-2 mb-2"';
  const fg = (w, label, body) => `<div class="form-group" style="${w ? 'width:' + w + 'px;' : 'flex:1;min-width:0;'}margin:0"><label>${label}</label>${body}</div>`;
  const e = (typeof rollFind === 'function') ? rollFind(_rollLoaded) : null;
  return `<div${row}>`
    + fg(0, 'Target number', `<input type="number" id="${id}-tn" placeholder="none"${sz} oninput="mmrDiceTnTyped('${id}')">`)
    + fg(compact ? 74 : 0, 'Target DR', `<input type="number" id="${id}-dr" placeholder="0" min="0"${sz} title="The target's damage reduction. It comes off your damage multiplier.">`)
    + '</div>'
    + `<div${row}>`
    + fg(0, 'Set it from', `<select id="${id}-tnpick"${sz} onchange="mmrDiceTnPick('${id}')">${mmrDiceTnOptions(e)}</select>`)
    + fg(0, 'How hard', `<select id="${id}-adj"${sz} onchange="mmrDiceTnPick('${id}')" title="Only changes a Challenging target number">`
      + MMR_TN_ADJ.map(a => `<option value="${a[1]}"${a[1] === 0 ? ' selected' : ''}>${a[0]}${a[1] ? ' (' + mmrMod(a[1]) + ')' : ''}</option>`).join('') + '</select>')
    + '</div>';
}
// Choosing where the target number comes from writes the number, so it can still be
// corrected by hand. Challenging is 10 + Rank, moved by the adjective (p. 13); a
// character's defense is their own number and no adjective touches it.
function mmrDiceTnPick(id) {
  const g = f => document.getElementById(id + '-' + f);
  const pick = (g('tnpick') || {}).value || '';
  const tn = g('tn'), dr = g('dr');
  if (!tn || !pick) return;
  if (pick.indexOf('rank:') === 0) {
    tn.value = 10 + Number(pick.slice(5)) + (Number((g('adj') || {}).value) || 0);
    return;
  }
  const n = (S.npcs || [])[Number(pick.slice(4))];
  const e = rollFind(_rollLoaded);
  if (!n || !e) return;
  const def = mmrNpcDefense(n, e.vs);
  if (def !== null) tn.value = def;
  // Their damage reduction, when the roll says which kind of damage it deals. The books
  // print it as a minus ("-2"), and the rows keep it as printed.
  if (dr && e.dmg && e.dmg.pool) dr.value = Math.abs(Number(e.dmg.pool === 'focus' ? n.focusDR : n.healthDR) || 0) || '';
}
function mmrDiceTnTyped(id) {
  const p = document.getElementById(id + '-tnpick');
  if (p) p.value = '';
}
// A new thing to roll: the targets on offer follow it, an edge its text grants is set,
// and the last roll's target number does not carry over to a different roll.
function mmrDiceOnPick(id, e) {
  const g = f => document.getElementById(id + '-' + f);
  if (g('tnpick')) g('tnpick').innerHTML = mmrDiceTnOptions(e);
  if (g('adv')) g('adv').value = String((e && e.adv) || 0);
  if (g('tn')) { g('tn').value = (e && e.tn) ? e.tn : ''; g('tn').disabled = !!(e && (e.tn || e.kind === 'init')); }
  if (g('dr')) g('dr').value = '';
}
function mmrDiceReadForm(id) {
  const g = f => document.getElementById(id + '-' + f);
  const pick = (g('tnpick') || {}).value || '';
  const out = { tn: parseInt((g('tn') || {}).value, 10) || 0, dr: parseInt((g('dr') || {}).value, 10) || 0 };
  if (pick.indexOf('npc:') === 0) {
    const n = (S.npcs || [])[Number(pick.slice(4))];
    if (n && n.name) out.vsName = String(n.name);
  } else if (pick.indexOf('rank:') === 0) {
    const adj = Number((g('adj') || {}).value) || 0;
    out.vsName = (MMR_TN_ADJ.filter(a => a[1] === adj)[0] || ['Challenging'])[0] + ' for Rank ' + pick.slice(5);
  }
  return out;
}

// ─── the result ──────────────────────────────────────────────────────────────
function mmrStepText(s) {
  const t = f => mmrDieText(s.i, f);
  const which = s.i === 1 ? 'the Marvel die' : 'a d6';
  return (s.k === 'edge' ? 'Edge' : 'Trouble') + ': rerolled ' + which + ' (' + t(s.was) + '), got ' + t(s.got)
    + (s.kept === s.got ? (s.got === s.was ? ', no change' : ', kept it') : ', kept the ' + t(s.was));
}
function mmrRollDamageText(d) {
  const g = d.dmg;
  if (!g) return '';
  const what = g.pool === 'focus' ? 'Focus damage' : g.pool === 'health' ? 'Health damage' : 'Damage';
  if (g.none) return what + ': none. Damage reduction ' + d.dr + ' takes the ×' + g.mult + ' multiplier below 1.';
  const mult = d.dr ? '(' + g.mult + ' − ' + d.dr + ')' : String(g.mult);
  return what + ': ' + g.die + ' × ' + mult + ' ' + (g.flat < 0 ? '− ' + (-g.flat) : '+ ' + g.flat) + ' = ' + g.base
    + (d.fantastic ? ', doubled for the Fantastic success = ' + g.amount : '');
}
function mmrRecoverText(d) {
  const r = d.rec;
  if (!r) return '';
  if (d.success === false) return 'Nothing recovered.';
  return 'Recover ' + r.amount + ' ' + r.pool + ': ' + r.die + ' × Rank ' + r.rank + ' + ' + r.flat + ' = ' + r.base
    + (d.fantastic ? ', doubled' : '') + ' (up to the maximum).';
}
// One paragraph of the whole roll, for the log.
function mmrRollText(d) {
  const face = d.dice.map((f, i) => mmrDieText(i, f)).join(' ');
  let t = face + ' = ' + d.sum + (d.value ? ' ' + mmrMod(d.value) : '') + (d.mod ? ' ' + mmrMod(d.mod) + ' mod' : '') + ', total ' + d.total;
  if (d.tn) t += ' against ' + d.tn + (d.vsName ? ' (' + d.vsName + ')' : '');
  t += '.';
  (d.steps || []).forEach(s => { t += ' ' + mmrStepText(s) + '.'; });
  if (d.dmg && d.success !== false) t += ' ' + mmrRollDamageText(d) + (/\.$/.test(mmrRollDamageText(d)) ? '' : '.');
  if (d.rec) t += ' ' + mmrRecoverText(d);
  return t;
}
function mmrIsHeroRoll() {
  return typeof S !== 'undefined' && S && S.char && typeof mmrIsOwned === 'function' && mmrIsOwned(S.char);
}
// The gauge a solo Issue is keeping, when there is one with room on it (core/log.js).
function mmrSoloGauge() {
  if (typeof logSoloCfg !== 'function' || !logSoloCfg() || typeof logLastBreak !== 'function') return null;
  const bi = logLastBreak();
  const b = bi >= 0 ? (S.notes || [])[bi] : null;
  if (!b || b.mode !== 'solo') return null;
  const g = logGauge(bi);
  return (g && !g.full) ? { bi: bi, g: g } : null;
}
function mmrRollResultHTML(d) {
  const live = d.edges > 0;
  let h = `<div class="mmr-dice${live ? ' is-live' : ''}">`;
  d.dice.forEach((f, i) => {
    const cls = 'mmr-d' + (i === 1 ? ' is-m' : '') + (i === 1 && f === 1 ? ' is-fan' : '');
    h += live
      ? `<button class="${cls}" onclick="mmrEdgeReroll(${i})" title="Reroll ${i === 1 ? 'the Marvel die' : 'this die'} and keep the better">${mmrDieText(i, f)}</button>`
      : `<span class="${cls}">${mmrDieText(i, f)}</span>`;
  });
  h += '</div>';
  if (live) {
    h += `<div class="mmr-roll-ask">${d.edges > 1 ? d.edges + ' edges' : 'An edge'}: tap a die to reroll it. You keep the better of the two.</div>`
      + `<div class="mmr-roll-acts"><button class="btn btn-secondary btn-xs" onclick="mmrEdgeSkip()">Keep this roll</button></div>`;
  }
  if ((d.steps || []).length || d.ignored) {
    h += '<div class="mmr-roll-steps">' + (d.steps || []).map(s => `<div>${esc(mmrStepText(s))}</div>`).join('')
      + (d.ignored ? '<div>6 M 6 ignores the trouble.</div>' : '') + '</div>';
  }
  h += `<div class="mmr-roll-line">${esc(d.label || 'd616')}`
    + (d.value ? ' ' + esc(mmrMod(d.value)) : '') + (d.mod ? ' | Mod ' + esc(mmrMod(d.mod)) : '')
    + (d.tn ? ' | vs ' + d.tn + (d.vsName ? ' (' + esc(d.vsName) + ')' : '') : '') + '</div>';
  h += `<div class="mmr-roll-total">${d.total}</div>`;
  const deg = d.degree;
  if (deg) {
    h += `<div class="mmr-roll-deg" style="color:${deg.color}">${esc(deg.name)}</div>`;
    if (deg.desc) h += `<div class="mmr-roll-note">${esc(deg.desc)}</div>`;
  }
  if (d.dmg && d.success !== false) {
    h += `<div class="mmr-roll-dmg">${d.tn ? '' : 'If it hits. '}${esc(mmrRollDamageText(d))}</div>`;
  }
  if (d.rec) {
    h += `<div class="mmr-roll-dmg">${esc(mmrRecoverText(d))}</div>`
      + `<div class="mmr-roll-note">${d.paid ? '1 Karma spent on the recovery.' : 'No Karma left to spend: this only counts if something else grants the recovery.'}</div>`;
  }
  if (d.effect) h += `<div class="mmr-roll-eff">${esc(d.effect)}${d.page ? ' <span class="mmr-page">p.&nbsp;' + esc(String(d.page)) + '</span>' : ''}</div>`;
  // What can still be done to this roll.
  let acts = '';
  if (mmrIsHeroRoll()) {
    const k = mmrKarmaNow(S.char);
    if (!live && !d.karmaSpent && !d.ultimate && k > 0) {
      acts += `<button class="btn btn-gold btn-xs" onclick="mmrKarmaEdge()" title="One point of Karma buys an edge on a check you just made. One point a check.">Spend Karma for an edge (${k} left)</button>`;
    }
    if (d.ultimate && !d.momentum && mmrSoloGauge()) {
      acts += `<button class="btn btn-gold btn-xs" onclick="mmrRollMomentum()" title="Solo Rules: an ultimate Fantastic success can fill a Momentum box">+ Momentum</button>`;
    }
  }
  if (!live) acts += d.logged ? '<span class="mmr-roll-note">In the log.</span>'
    : `<button class="btn btn-secondary btn-xs" onclick="mmrRollLog()" title="Write this roll into the ${esc(lexU('log'))}">Log this roll</button>`;
  if (acts) h += `<div class="mmr-roll-acts">${acts}</div>`;
  return h;
}

// ─── what you can do to a roll ───────────────────────────────────────────────
function mmrLiveRoll() {
  const d = (typeof S !== 'undefined' && S) ? S.dice : null;
  return (d && Array.isArray(d.dice) && d.systemId === SYS.id) ? d : null;
}
function mmrEdgeReroll(i) {
  const d = mmrLiveRoll();
  if (!d || !(d.edges > 0) || i < 0 || i > 2) return;
  d.steps = d.steps || [];
  mmrReroll(d, i, 'edge');
  d.edges--;
  mmrScore(d);
  // A line of its own on the table's feed, named so nobody reads it as a second roll.
  d.skill = (d.label || 'd616') + ' (edge)';
  sysRollUpdate();
}
function mmrEdgeSkip() {
  const d = mmrLiveRoll();
  if (!d) return;
  d.edges = 0;
  save(); sysRefreshRoll();
}
// After the roll, a point of Karma for an edge; one point a check (p. 20).
function mmrKarmaEdge() {
  const d = mmrLiveRoll();
  if (!d || d.karmaSpent || d.ultimate || !mmrIsHeroRoll() || !mmrKarmaTake()) return;
  d.karmaSpent = true;
  d.edges = (d.edges || 0) + 1;
  save(); sysRefreshRoll();
}
function mmrRollMomentum() {
  const d = mmrLiveRoll(), s = mmrSoloGauge();
  if (!d || !d.ultimate || d.momentum || !s) return;
  const full = s.g.m + s.g.p + 1 >= s.g.size;
  S.notes.splice(logIssueEnd(s.bi), 0, { type: 'gauge', side: 'm', emoji: '⚡',
    title: 'Momentum' + (full ? ' — the gauge is full' : ''),
    body: 'An ultimate Fantastic success: ' + (d.label || 'd616') + '.', date: logToday() });
  d.momentum = true;
  save(); sysRefreshRoll();
}
// Rolls stay out of the log unless one is worth keeping.
function mmrRollLog() {
  const d = mmrLiveRoll();
  if (!d || d.logged) return;
  S.notes = S.notes || [];
  S.notes.push({ type: 'supplemental', emoji: '🎲',
    title: (d.label || 'd616') + ': ' + d.total + (d.degree ? ' — ' + d.degree.name : ''),
    body: mmrRollText(d), date: (typeof logToday === 'function') ? logToday() : '' });
  d.logged = true;
  save(); sysRefreshRoll();
}

// ─── the sheet's die buttons ─────────────────────────────────────────────────
// Set while a hero's own sheet is being drawn for reading (sheet.js): the refs that hero
// can roll. The Official tab and a table's copy draw the same cards with no buttons.
let _mmrDieRefs = null;
function mmrDieBtn(ref, title) {
  if (!_mmrDieRefs || !_mmrDieRefs[ref]) return '';
  return `<button class="mmr-die" data-r="${esc(ref)}" onclick="sysOpenRoller(this.dataset.r,this)" title="${esc(title || 'Roll this')}">&#127922;</button>`;
}
function mmrDieRefsFor(ch) {
  const m = {};
  mmrRollEntries(ch).forEach(e => { m[e.ref] = 1; });
  return m;
}
