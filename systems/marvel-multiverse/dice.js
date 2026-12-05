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
  bonus: { id: 'bonus', name: 'Fantastic: you act in the bonus round', color: 'var(--cyan)',
    desc: 'Unless you were surprised: a surprised character sits the bonus round out.' },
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
  // A power may say otherwise, and then its own words win (p. 14): half damage on a
  // success and full on a Fantastic one, damage only on a Fantastic one, triple. `s` and
  // `f` are what a plain and a Fantastic success multiply the damage by. Some attacks
  // ignore damage reduction, always or on a Fantastic success, and an adamantium weapon
  // ignores a level of it.
  if (d.dmg) {
    const g = d.dmg;
    const skip = g.noDR === 'always' || (g.noDR === 'fantastic' && d.fantastic);
    const dr = skip ? 0 : Math.max(0, (d.dr || 0) - (g.wIgnore || 0));
    const x = g.mult - dr;
    g.die = v[1];
    g.dr = dr;
    g.x = x;
    g.none = x < 1;
    g.base = g.none ? 0 : v[1] * x + g.flat;
    g.factor = d.fantastic ? (g.f === undefined ? 2 : g.f) : (g.s === undefined ? 1 : g.s);
    g.amount = Math.floor(g.base * g.factor);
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
  if (e && e.dmg) {
    d.dmg = { mult: Number(e.dmg.mult) || 0, flat: Number(e.dmg.flat) || 0, pool: e.dmg.pool || '' };
    if (typeof e.dmg.s === 'number') d.dmg.s = e.dmg.s;
    if (typeof e.dmg.f === 'number') d.dmg.f = e.dmg.f;
    if (e.dmg.noDR) d.dmg.noDR = e.dmg.noDR;
  }
  // A weapon in hand. Its bonus does not add to Mighty or anything else: the largest
  // bonus counts and the rest do nothing (p. 34), so the multiplier is the larger of the
  // sheet's printed one and Rank plus the weapon's. A weapon with a multiplier of its own
  // (a grenade's ×2) uses that and not the thrower's.
  if (d.dmg && o.weapon && mmrTakesWeapon(e)) {
    const w = mmrWeaponFind(e.abil, o.weapon);
    if (w) {
      d.dmg.printed = d.dmg.mult;
      d.dmg.mult = mmrWeaponMult(w, d.dmg.mult);
      d.dmg.weapon = w.name;
      d.dmg.wtext = w.text;
      if (w.own) d.dmg.wOwn = true;
      if (w.ignoreDR) d.dmg.wIgnore = w.ignoreDR;
      if (w.effect) d.dmg.wnote = w.effect;
    }
  }
  if (e && e.cost) d.cost = { n: e.cost.n, text: e.cost.text };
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

// Karma, and what is left of Health and Focus, live in pools.js.

// ─── what a power's words ask you to roll ────────────────────────────────────
// "makes a ranged attack", "makes an Ego check against the target's Vigilance defense",
// "makes a close attack with an edge". About 145 of the powers say one of these. A close
// attack is Melee against Melee defense and a ranged one Agility against Agility defense
// (p. 30); anything else names its own. A roll against a defense is an attack and adds
// the ability score; the non-combat number is for "checks other than attacks".
// Null for a power with nothing to roll. The player can always roll something else.
// How much of the regular damage a sentence says is dealt: half, regular, double, triple.
// Null when the sentence deals none. "half that much Focus" is healing, not damage, so
// the multiple has to sit beside the word damage.
function mmrDamageFactor(sentence) {
  // "grants Health Damage Reduction 1" is protection, not damage dealt.
  const s = String(sentence || '').replace(/Damage Reduction/gi, 'DR');
  if (!/\bdamage\b/i.test(s)) return null;
  if (/not doubled/i.test(s)) return 1;
  if (/\bhalf\b[^,.;]{0,30}\bdamage\b/i.test(s)) return 0.5;
  if (/\btriple\b[^,.;]{0,30}\bdamage\b|\bdamage is tripled\b/i.test(s)) return 3;
  if (/\b(?:double|twice)\b[^,.;]{0,30}\bdamage\b|\bdamage is doubled\b/i.test(s)) return 2;
  return 1;
}
// What a power's text says its damage is on a plain success and on a Fantastic one.
// Null when it deals none either way.
function mmrPowerDamage(text) {
  const ss = String(text || '').replace(/\bvs\./gi, 'vs').split(/(?<=\.)\s+/);
  const isFan = x => /\bFantastic\b/i.test(x);
  const plain = ss.filter(x => !isFan(x));
  const fan = ss.filter(isFan).join(' ');
  const hitRe = /\b(?:is a success|it's a success|on a success|on each success|each success does|succeeds|is successful|success against)\b/i;
  const hitAt = ss.findIndex(x => !isFan(x) && hitRe.test(x));
  let onHit = plain.filter(x => hitRe.test(x)).join(' ');
  // "If the attack is a success, the object explodes. All targets within 2 spaces take
  // regular damage.": the damage of the success is in the sentence after it.
  const next = hitAt >= 0 ? (ss[hitAt + 1] || '') : '';
  if (onHit && mmrDamageFactor(onHit) === null && next && !isFan(next) && !/^(?:If|A failure|On a failure)\b/i.test(next) && mmrDamageFactor(next) !== null) onHit += ' ' + next;
  // What a success does, from the sentence that says so; a power that never says "on a
  // success" states its damage in some other plain sentence, or deals none without an M.
  let s = onHit ? mmrDamageFactor(onHit) : null;
  if (s === null && !onHit) {
    const any = plain.filter(x => mmrDamageFactor(x) !== null && !/Damage Reduction/i.test(x))[0];
    s = any ? mmrDamageFactor(any) : null;
  }
  const fSaid = mmrDamageFactor(fan);
  if (s === null && fSaid === null) return null;
  s = s === null ? 0 : s;
  // A Fantastic sentence that names its damage is the damage. One that only adds an
  // effect ("is also knocked prone") leaves the damage as it was: the book writes
  // "double damage" where it means it. No Fantastic sentence at all is the default: double.
  const f = fSaid !== null ? fSaid : (fan ? s : s * 2);
  return { s: s, f: f };
}
// Powers whose text describes a check that is somebody else's to make.
const MMR_NO_ROLL = { 'Invisibility': 1, 'Webtrapping': 1 };
function mmrPowerRoll(effect) {
  const t = String(effect || '');
  const AB = 'Melee|Agility|Resilience|Vigilance|Ego|Logic';
  const m = new RegExp('\\b(?:makes?|requires?) (?:an?|one|a single) (?:successful |bare-handed )?(close|ranged|' + AB + ')(?: vs\\.? TN (\\d+))?(?: action)? (attack|check)', 'i').exec(t);
  if (!m) return null;
  const word = m[3].toLowerCase();
  const w = m[1].toLowerCase();
  const abil = w === 'close' ? 'melee' : w === 'ranged' ? 'agility' : w;
  // The rest of that sentence. "vs." ends in a full stop that does not end the sentence.
  let rest = t.slice(m.index + m[0].length).replace(/\bvs\./gi, 'vs');
  const stop = rest.search(/\.(\s|$)/);
  if (stop >= 0) rest = rest.slice(0, stop);
  const a = /^\s*with (a double edge|an edge|double trouble|trouble)/i.exec(rest);
  const adv = a ? ({ 'a double edge': 2, 'an edge': 1, 'double trouble': -2, 'trouble': -1 })[a[1].toLowerCase()] : 0;
  let vs = '';
  const v1 = new RegExp('\\b(' + AB + ")(?:'s)? defense", 'i').exec(rest);
  // "against the attacker's Agility check result" is a roll to beat, not a defense.
  const v2 = v1 ? null : new RegExp('\\b(?:against|vs|to) [^.]{0,40}?\\b(' + AB + ')\\b(?! (?:check|attack|action))', 'i').exec(rest);
  const beats = /\b(?:check|attack) result\b/i.test(rest);
  if (v1) vs = v1[1].toLowerCase();
  else if (v2 && !beats) vs = v2[1].toLowerCase();
  else if (beats) vs = '';
  else if (w === 'close' || (w === 'melee' && word === 'attack')) vs = 'melee';
  else if (w === 'ranged' || (w === 'agility' && word === 'attack')) vs = 'agility';
  // The roll's own outcome: from its sentence on, and not the follow-up rolls a power
  // allows on later turns, whose damage is theirs and not this attack's.
  let own = t.slice(m.index);
  const later = own.slice(m[0].length).search(/\b(?:During the character's subsequent turns|on each subsequent round|On (?:later|subsequent) turns)\b/i);
  if (later >= 0) own = own.slice(0, m[0].length + later);
  const dmg = mmrPowerDamage(own);
  // An attack adds the ability score. A check adds the non-combat number even when it
  // is rolled against somebody's defense: the bonus is for "checks other than attacks",
  // and the book calls these checks. One that deals damage is an attack by any name.
  const attack = word === 'attack' || !!dmg;
  // A Melee check "to touch the target" that hurts is a close attack like any other.
  if (!vs && !beats && attack && (abil === 'melee' || abil === 'agility')) vs = abil;
  // "apply Health Damage Reduction" is not Health damage, and "any damage taken is then
  // applied to the target's Focus" is Focus damage without the two words together.
  // Nor is "(instead of Health damage)".
  const tp = own.replace(/Damage Reduction/gi, 'DR').replace(/instead of (?:Health|Focus) damage/gi, '');
  const focus = /\bFocus damage\b|\bdamage to their Focus\b|\bapplied to the target's Focus\b/i.test(tp), health = /\bHealth damage\b/i.test(tp);
  const out = {
    abil: abil, attack: attack, vs: vs, adv: adv, damage: !!dmg,
    // Close and ranged attacks are physical unless the power says Focus.
    pool: focus && !health ? 'focus' : (health || abil === 'melee' || abil === 'agility') ? (focus && !health ? 'focus' : 'health') : (focus ? 'focus' : ''),
  };
  if (m[2]) out.tn = Number(m[2]);
  if (dmg) { out.s = dmg.s; out.f = dmg.f; }
  // "apply Health Damage Reduction normally" on an attack that hurts Focus: the reduction
  // is the Health one. "ignoring any Health Damage Reduction": none applies.
  if (/\bapply Health Damage Reduction\b/i.test(t)) out.drPool = 'health';
  const ign = /\bignor\w+ (?:any |all |the target's )?(?:Health |Focus )?Damage Reduction\b/i;
  if (ign.test(t)) out.noDR = ign.test(t.replace(/\bvs\./gi, 'vs').split(/(?<=\.)\s+/).filter(x => !/\bFantastic\b/i.test(x)).join(' ')) ? 'always' : 'fantastic';
  return out;
}

// "5 Focus", "10 or more Focus", "5Focus per turn": the least a power costs to use once.
// Null for "Varies" and the ones that point at another power.
function mmrFocusCost(text) {
  const m = /^\s*(\d+)\s*(or more\s+)?Focus\b/i.exec(String(text || ''));
  return m ? { n: Number(m[1]), text: String(text).replace(/(\d)Focus/, '$1 Focus') } : null;
}

// ─── weapons ─────────────────────────────────────────────────────────────────
// What a close (Melee) or ranged (Agility) attack can be made with: the hero's own iconic
// items and iconic-weapon powers first, then the books' common weapons (rules.js MMR_GEAR;
// mounted weapons are a vehicle's and are not offered to a hand).
function mmrWeaponBonus(s) {
  const m = /^([+×x-]?)\s*(\d+)$/.exec(String(s === undefined || s === null ? '' : s).trim());
  if (!m) return null;
  return (m[1] === '×' || m[1] === 'x') ? { own: true, n: Number(m[2]) } : { own: false, n: (m[1] === '-' ? -1 : 1) * Number(m[2]) };
}
function mmrWeaponsFor(eff, abil) {
  if (!eff || (abil !== 'melee' && abil !== 'agility')) return [];
  const out = [], seen = {};
  const add = (name, bonus, group, range, effect, ignoreDR) => {
    const b = mmrWeaponBonus(bonus), key = String(name).toLowerCase();
    if (!b || seen[key]) return;
    seen[key] = 1;
    const w = { name: String(name), bonus: b, text: (b.own ? '×' : (b.n < 0 ? '−' : '+')) + Math.abs(b.n), group: group };
    if (b.own) w.own = true;
    if (range) w.range = String(range);
    if (effect) w.effect = String(effect);
    if (ignoreDR) { w.ignoreDR = ignoreDR; w.effect = (w.effect ? w.effect + ' ' : '') + 'Ignores ' + ignoreDR + ' level' + (ignoreDR === 1 ? '' : 's') + ' of Health damage reduction.'; }
    out.push(w);
  };
  const line = it => (typeof mmrWeaponParse === 'function' ? mmrWeaponParse(mmrItemWeaponLine(it)) : null);
  // Adamantium: "Ignores 1 level of Health Damage Reduction", on the item or in the brackets.
  const ignores = text => { const m = /\bignores? (\d+) levels? of (?:Health )?(?:DR|Damage Reduction)\b/i.exec(String(text || '')); return m ? Number(m[1]) : 0; };
  (eff.items || []).filter(it => it && !it.lost).forEach(it => {
    const w = line(it);
    if (w && w[abil]) add(it.name, w[abil], 'Yours', abil === 'melee' ? w.reach : w.range, '', ignores((it.powers || []).join(' | ')));
  });
  (eff.powers || []).forEach(x => {
    const n = String((x && x.name) || '');
    if (!/^Iconic Weapon:/i.test(n)) return;
    const cat = (typeof mmrIconicWeaponMatch === 'function') ? mmrIconicWeaponMatch(n) : null;
    const name = cat ? cat.name : n.replace(/^Iconic Weapon:\s*/i, '').replace(/\s*[([].*$/, '').trim();
    const w = cat ? line(cat) : null;
    const ign = ignores(n) || (cat ? ignores((cat.powers || []).join(' | ')) : 0);
    if (w && w[abil]) { add(name, w[abil], 'Yours', abil === 'melee' ? w.reach : w.range, '', ign); return; }
    // The Core book prints the bonus in the power's own brackets: "[+1 Melee damage
    // multiplier; ...]", or with no ability named, which is then either.
    const m = /([+]\s*\d+)\s*(?:(Melee and Agility|Melee\/Agility|Melee|Agility)\s+)?damage multiplier/i.exec(n);
    if (m && (!m[2] || m[2].toLowerCase().indexOf(abil) >= 0)) add(name, m[1].replace(/\s+/g, ''), 'Yours', '', '', ign);
  });
  const G = (typeof MMR_GEAR === 'undefined') ? {} : MMR_GEAR;
  Object.keys(G).forEach(k => {
    const r = G[k];
    // A stun gun, a smoke grenade: rolled against another defense and dealing no damage,
    // so the bonus the table prints for them is not a damage multiplier to offer here.
    if (!r || r.kind !== 'weapon' || MMR_NO_DAMAGE_GEAR[k] || /\bno other damage\b|\bharmless\b/i.test(String(r.effect || ''))) return;
    const reach = /reach/i.test(String(r.range || ''));
    if (abil === 'melee') {
      if (r.melee) add(k, r.melee.bonus, 'Common weapons', r.melee.range, r.effect);
      else if (r.bonus && reach) add(k, r.bonus, 'Common weapons', r.range, r.effect || r.note);
    } else {
      const t = r.ranged || r.thrown;
      if (t) add(r.ranged || /thrown/i.test(k) ? k : k + ' (thrown)', t.bonus, 'Common weapons', t.range, r.effect);
      else if (r.bonus && r.range && !reach) add(k, r.bonus, 'Common weapons', r.range, r.effect || r.note);
    }
  });
  return out;
}
const MMR_NO_DAMAGE_GEAR = { 'Stun Gun': 1, 'Night-Night Gun': 1, 'Stun Stick': 1, 'Flash-bang Grenade': 1, 'Smoke Grenade': 1, 'Tear-Gas Grenade': 1 };
// A weapon goes on a close or ranged attack, and on a power that is one and deals damage.
function mmrTakesWeapon(e) {
  return !!(e && e.dmg && (e.kind === 'attack' || e.kind === 'power') && (e.abil === 'melee' || e.abil === 'agility'));
}
function mmrWeaponMult(w, printed) {
  const eff = (typeof mmrEffective === 'function' && typeof S !== 'undefined' && S) ? mmrEffective(S.char) : null;
  const rank = eff ? (Number(eff.rank) || 0) : 0;
  return w.bonus.own ? w.bonus.n : Math.max(Number(printed) || 0, rank + w.bonus.n);
}
function mmrWeaponFind(abil, name) {
  const eff = (typeof mmrEffective === 'function' && typeof S !== 'undefined' && S) ? mmrEffective(S.char) : null;
  return mmrWeaponsFor(eff, abil).filter(w => w.name === name)[0] || null;
}
// The hero's own weapon that beats the printed multiplier by the most, if one does: the
// one they would reach for. Never a weapon with its own multiplier, and never a common one.
function mmrWeaponDefault(e) {
  if (!mmrTakesWeapon(e)) return '';
  const eff = mmrEffective(S.char);
  let best = '', top = e.dmg.mult;
  mmrWeaponsFor(eff, e.abil).forEach(w => {
    if (w.group !== 'Yours' || w.bonus.own) return;
    const m = mmrWeaponMult(w, e.dmg.mult);
    if (m > top) { top = m; best = w.name; }
  });
  return best;
}
function mmrDiceWeaponOptions(e) {
  if (!mmrTakesWeapon(e)) return '';
  const list = mmrWeaponsFor(mmrEffective(S.char), e.abil);
  if (!list.length) return '';
  let h = `<option value="">— none (×${e.dmg.mult} as printed) —</option>`, group = '';
  list.forEach(w => {
    if (w.group !== group) { if (group) h += '</optgroup>'; group = w.group; h += `<optgroup label="${esc(group)}">`; }
    h += `<option value="${esc(w.name)}">${esc(w.name)} (${esc(w.text)}) → ×${mmrWeaponMult(w, e.dmg.mult)}</option>`;
  });
  return h + '</optgroup>';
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
    if (!r || !r.rule || !r.rule.effect || MMR_NO_ROLL[r.name]) return;
    // The power's own words, without the later books' notes mmrPowerRule adds under them:
    // a note about somebody else's roll must not become this hero's.
    const raw = (typeof mmrRuleFor === 'function' && MMR_POWER_RULES[r.name]) ? mmrRuleFor(MMR_POWER_RULES, printed) : null;
    const text = (raw && raw.rule && raw.rule.effect) ? raw.rule.effect : r.rule.effect;
    const pr = mmrPowerRoll(text);
    if (!pr) return;
    const ref = mmrRollRef('power', printed);
    if (seen[ref]) return;
    seen[ref] = 1;
    const val = pr.attack ? score(pr.abil) : check(pr.abil);
    const e = {
      ref: ref, kind: 'power', name: r.name, power: r.name, effect: String(text),
      note: MMR_ABILITY_NAME[pr.abil] + ' ' + mmrMod(val) + (pr.tn ? ' vs ' + pr.tn : pr.vs ? ' vs ' + MMR_ABILITY_NAME[pr.vs] + ' defense' : ''),
      value: val, abil: pr.abil, vs: pr.vs, adv: pr.adv, group: 'Powers', rank: 0,
    };
    if (r.rule.page) e.page = r.rule.page;
    const cost = mmrFocusCost(r.rule.cost);
    if (cost) e.cost = cost;
    if (pr.tn) e.tn = pr.tn;
    if (pr.damage) {
      e.dmg = dmgOf(pr.abil, pr.pool);
      e.dmg.s = pr.s; e.dmg.f = pr.f;
      if (pr.drPool) e.dmg.drPool = pr.drPool;
      if (pr.noDR) e.dmg.noDR = pr.noDR;
    }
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
  const m = new RegExp(name + '\\s+[-+−]?\\d+\\s*\\(\\s*Defense\\s+([-+−]?\\d+)', 'i').exec(String(n.abilities || ''));
  if (m) return Number(m[1].replace('−', '-'));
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
    t.forEach(x => { h += `<option value="npc:${x.i}" data-n="${esc(x.name)}">${esc(x.name)} (${x.def})</option>`; });
    h += '</optgroup>';
  }
  return h;
}
function mmrDiceFormExtra(id, compact) {
  const sz = compact ? ' style="font-size:12px;padding:7px"' : '';
  const row = compact ? ' style="display:flex;gap:6px;margin-bottom:6px"' : ' class="grid-2 mb-2"';
  const fg = (w, label, body) => `<div class="form-group" style="${w ? 'width:' + w + 'px;' : 'flex:1;min-width:0;'}margin:0"><label>${label}</label>${body}</div>`;
  const e = (typeof rollFind === 'function') ? rollFind(_rollLoaded) : null;
  const wopts = mmrDiceWeaponOptions(e);
  return `<div${row}>`
    + fg(0, 'Target number', `<input type="number" id="${id}-tn" placeholder="none"${sz} oninput="mmrDiceTnTyped('${id}')">`)
    + fg(compact ? 74 : 0, 'Target DR', `<input type="number" id="${id}-dr" placeholder="0" min="0"${sz} title="The target's damage reduction. It comes off your damage multiplier.">`)
    + '</div>'
    + `<div${row}>`
    + fg(0, 'Set it from', `<select id="${id}-tnpick"${sz} onchange="mmrDiceTnPick('${id}')">${mmrDiceTnOptions(e)}</select>`)
    + fg(0, 'How hard', `<select id="${id}-adj"${sz} onchange="mmrDiceTnPick('${id}')" title="Only changes a Challenging target number">`
      + MMR_TN_ADJ.map(a => `<option value="${a[1]}"${a[1] === 0 ? ' selected' : ''}>${a[0]}${a[1] ? ' (' + mmrMod(a[1]) + ')' : ''}</option>`).join('') + '</select>')
    + '</div>'
    // Only a close or ranged attack has a weapon to choose; the row is there for the rest
    // and hidden, so picking an attack does not have to rebuild the form.
    + `<div id="${id}-wpnrow" style="margin-bottom:${compact ? 6 : 12}px;${wopts ? '' : 'display:none'}">`
    + `<div class="form-group" style="margin:0"><label>Weapon</label><select id="${id}-wpn"${sz} title="A weapon's bonus does not add to the sheet's: the larger one counts.">${wopts}</select></div></div>`;
}
// ─── the ability bar ─────────────────────────────────────────────────────────
// Everything a hero rolls hangs off one of six abilities: its check, its attack and the
// damage that goes with it, the powers that use it. So the roller starts there. Tap an
// ability and its check is loaded, against the target number for a Challenging task at
// the hero's own Rank (10 + Rank, p. 13); what else rolls on that ability sits under it,
// one tap each.
function mmrDiceAbilOf(e) {
  if (!e) return '';
  // Initiative is rolled on Vigilance.
  return e.kind === 'init' ? 'vigilance' : (e.abil || '');
}
function mmrDiceRank() {
  const eff = (typeof mmrEffective === 'function' && typeof S !== 'undefined' && S) ? mmrEffective(S.char) : null;
  return (eff && !eff.rankX) ? (Number(eff.rank) || 0) : 0;
}
function mmrDiceChipLabel(e) {
  if (e.kind === 'check') return 'Check ' + mmrMod(e.value);
  if (e.kind === 'attack') return 'Attack ' + mmrMod(e.value) + (e.dmg ? ' · ×' + e.dmg.mult : '');
  if (e.kind === 'init') return 'Initiative ' + mmrMod(e.value);
  return e.name;
}
function mmrDiceChipsHTML(id, abil, cur) {
  if (!abil) return '<span class="mmr-achip-hint">Pick an ability, then what to do with it.</span>';
  const order = { check: 0, attack: 1, init: 2, recover: 3, power: 4 };
  const list = (typeof rollEntries === 'function' ? rollEntries() : []).filter(e => mmrDiceAbilOf(e) === abil)
    .sort((a, b) => (order[a.kind] === undefined ? 9 : order[a.kind]) - (order[b.kind] === undefined ? 9 : order[b.kind]));
  return list.map(e => `<button type="button" class="mmr-achip${e.ref === cur ? ' is-on' : ''}" data-r="${esc(e.ref)}"`
    + ` onclick="mmrDiceChip('${id}',this.dataset.r)" title="${esc((e.rollName || e.name) + (e.note ? ' · ' + e.note : ''))}">${esc(mmrDiceChipLabel(e))}</button>`).join('');
}
function mmrDiceFormHead(id, compact) {
  const list = (typeof rollEntries === 'function') ? rollEntries() : [];
  const e = (typeof rollFind === 'function') ? rollFind(_rollLoaded) : null;
  const sel = mmrDiceAbilOf(e);
  const eff = (typeof mmrEffective === 'function' && typeof S !== 'undefined' && S) ? mmrEffective(S.char) : null;
  let bar = '';
  MMR_ABILITY_ORDER.forEach(([k, n]) => {
    const c = list.filter(x => x.kind === 'check' && x.abil === k)[0];
    if (!c) return;
    const a = eff && eff.abilities && eff.abilities[k];
    const score = (a && a.score !== undefined && a.score !== null && a.score !== '') ? Number(a.score) || 0 : c.value;
    bar += `<button type="button" class="mmr-abtn${k === sel ? ' is-on' : ''}" data-a="${k}" onclick="mmrDiceAbility('${id}',this.dataset.a)"`
      + ` title="Roll ${esc(n)}"><b>${esc(n[0])}</b><span>${esc(mmrMod(score))}</span></button>`;
  });
  if (!bar) return '';
  return `<div class="mmr-abar${compact ? ' is-compact' : ''}" id="${id}-abar">${bar}</div>`
    + `<div class="mmr-achips" id="${id}-achips" data-a="${esc(sel)}">${mmrDiceChipsHTML(id, sel, e ? e.ref : '')}</div>`;
}
// The bar follows what is loaded, however it was loaded. Classes move rather than the
// markup: the button just pressed stays the button, and keeps the focus it was given.
function mmrDiceBarSync(id, e) {
  const bar = document.getElementById(id + '-abar'), chips = document.getElementById(id + '-achips');
  if (!bar || !chips) return;
  const abil = mmrDiceAbilOf(e), ref = e ? e.ref : '';
  [].slice.call(bar.querySelectorAll('.mmr-abtn')).forEach(b => b.classList.toggle('is-on', b.dataset.a === abil));
  if (chips.getAttribute('data-a') !== abil) {
    chips.setAttribute('data-a', abil);
    chips.innerHTML = mmrDiceChipsHTML(id, abil, ref);
  } else {
    [].slice.call(chips.querySelectorAll('.mmr-achip')).forEach(b => b.classList.toggle('is-on', b.dataset.r === ref));
  }
}
function mmrDiceLoad(id, ref) {
  const sel = document.getElementById(id + '-skill');
  if (!sel || typeof rollerPick !== 'function') return;
  sel.value = ref;
  // Not on the list (a hand-built character has only its checks): leave what was there.
  if (sel.value !== ref) return;
  rollerPick(id);
}
function mmrDiceAbility(id, abil) { mmrDiceLoad(id, mmrRollRef('check', abil)); }
function mmrDiceChip(id, ref) { mmrDiceLoad(id, ref); }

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
  const n = mmrDicePicked(id);
  const e = rollFind(_rollLoaded);
  if (!n || !e) return;
  const def = mmrNpcDefense(n, e.vs);
  if (def !== null) tn.value = def;
  // Their damage reduction, when the roll says which kind of damage it deals. The books
  // print it as a minus ("-2"), and the rows keep it as printed.
  // Not for an attack that ignores it outright.
  const drPool = e.dmg ? (e.dmg.drPool || e.dmg.pool) : '';
  if (dr && drPool && e.dmg.noDR !== 'always') dr.value = Math.abs(Number(drPool === 'focus' ? n.focusDR : n.healthDR) || 0) || '';
}
// The roster row the picker points at. The option carries a position, and the roster can
// change under an open form (a sync, a removal), so the name it was offered under has to
// match too; failing that, the row of that name wherever it now is.
function mmrDicePicked(id) {
  const sel = document.getElementById(id + '-tnpick');
  const pick = sel ? String(sel.value || '') : '';
  if (pick.indexOf('npc:') !== 0) return null;
  const opt = sel.options[sel.selectedIndex];
  const name = opt && opt.dataset ? String(opt.dataset.n || '') : '';
  const rows = S.npcs || [], at = rows[Number(pick.slice(4))];
  const is = n => !!n && String(n.name || 'Unnamed') === name;
  return is(at) ? at : (rows.filter(is)[0] || null);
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
  // A check with no number of its own starts at Challenging for the hero's Rank. An attack
  // does not: its number is somebody's defense, and a guess there reads as a verdict.
  const rank = mmrDiceRank();
  if (e && e.kind === 'check' && !e.tn && rank > 0 && g('tn')) {
    g('tn').value = 10 + rank;
    if (g('adj')) g('adj').value = '0';
    if (g('tnpick')) { g('tnpick').value = 'rank:' + rank; if (g('tnpick').value !== 'rank:' + rank) g('tnpick').value = ''; }
  }
  mmrDiceBarSync(id, e);
  if (g('dr')) g('dr').value = '';
  if (g('wpn')) {
    const w = mmrDiceWeaponOptions(e);
    g('wpn').innerHTML = w;
    g('wpn').value = w ? mmrWeaponDefault(e) : '';
    if (g('wpnrow')) g('wpnrow').style.display = w ? '' : 'none';
  }
}
function mmrDiceReadForm(id) {
  const g = f => document.getElementById(id + '-' + f);
  const pick = (g('tnpick') || {}).value || '';
  const out = { tn: parseInt((g('tn') || {}).value, 10) || 0, dr: parseInt((g('dr') || {}).value, 10) || 0 };
  if (g('wpn') && g('wpn').value) out.weapon = g('wpn').value;
  if (pick.indexOf('npc:') === 0) {
    // The name the number was set from, even if that row has since gone.
    const sel = g('tnpick'), opt = sel.options[sel.selectedIndex];
    const name = opt && opt.dataset ? String(opt.dataset.n || '') : '';
    if (name) out.vsName = name;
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
  const what = (g.pool === 'focus' ? 'Focus damage' : g.pool === 'health' ? 'Health damage' : 'Damage')
    + (g.weapon ? ' with ' + g.weapon + ' (' + g.wtext + ')' : '');
  const dr = g.dr === undefined ? (d.dr || 0) : g.dr;
  if (g.none) return what + ': none. ' + (dr ? 'Damage reduction ' + dr + ' takes the ×' + g.mult + ' multiplier below 1.' : 'Its multiplier is ×' + g.mult + '.');
  const fac = g.factor === undefined ? (d.fantastic ? 2 : 1) : g.factor;
  if (!fac) return what + ': none on a plain success. This one deals damage only on a Fantastic success.';
  const mult = dr ? '(' + g.mult + ' − ' + dr + ')' : String(g.mult);
  const how = fac === 1 ? '' : fac === 0.5 ? ', halved = ' : fac === 2 ? ', doubled = ' : fac === 3 ? ', tripled = ' : ', × ' + fac + ' = ';
  let t = what + ': ' + g.die + ' × ' + mult + ' ' + (g.flat < 0 ? '− ' + (-g.flat) : '+ ' + g.flat) + ' = ' + g.base + (how ? how + g.amount : '');
  if (d.fantastic && fac < 2) t += ' (this power\'s own Fantastic result, not the usual doubling)';
  if ((d.dr || 0) > dr) t += '. ' + (g.noDR ? 'It ignores damage reduction' : 'The weapon ignores ' + ((d.dr || 0) - dr) + ' of the damage reduction');
  return t;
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
  if (d.dmg && d.dmg.wnote) h += `<div class="mmr-roll-note">${esc(d.dmg.weapon)}: ${esc(d.dmg.wnote)}</div>`;
  if (d.effect) h += `<div class="mmr-roll-eff">${esc(d.effect)}${d.page ? ' <span class="mmr-page">p.&nbsp;' + esc(String(d.page)) + '</span>' : ''}</div>`;
  // What can still be done to this roll.
  let acts = '';
  if (mmrIsHeroRoll()) {
    const k = mmrKarmaNow(S.char);
    if (!live && !d.karmaSpent && !d.ultimate && k > 0) {
      acts += `<button class="btn btn-gold btn-xs" onclick="mmrKarmaEdge()" title="One point of Karma buys an edge on a check you just made. One point a check.">Spend Karma for an edge (${k} left)</button>`;
    }
    if (d.rec && d.success && !live) {
      acts += d.recDone ? `<span class="mmr-roll-note">${esc(d.rec.pool)} added.</span>`
        : `<button class="btn btn-gold btn-xs" onclick="mmrRollRecover()" title="Add it to your ${esc(d.rec.pool)}, up to the maximum">Add ${d.rec.amount} ${esc(d.rec.pool)}</button>`;
    }
    if (d.cost) {
      // Focus cannot be spent down below 1: damage does that, a cost never.
      acts += d.costPaid ? `<span class="mmr-roll-note">${d.cost.n} Focus spent.</span>`
        : mmrPoolNow(S.char, 'focus') - d.cost.n < 1 ? `<span class="mmr-roll-note">Not enough Focus to spend ${d.cost.n}: a cost cannot take you below 1.</span>`
          : `<button class="btn btn-secondary btn-xs" onclick="mmrRollPay()" title="This power costs ${esc(d.cost.text)}">Spend ${d.cost.n} Focus</button>`;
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
  mmrRollRelog(d);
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
// A successful recovery goes onto the pool it was rolled for, once, up to the maximum.
function mmrRollRecover() {
  const d = mmrLiveRoll();
  if (!d || !d.rec || !d.success || d.recDone || d.edges > 0 || !mmrIsHeroRoll()) return;
  const k = String(d.rec.pool).toLowerCase();
  if (!mmrPoolWrite(k, mmrPoolNow(S.char, k) + d.rec.amount)) return;
  d.recDone = true;
  mmrPoolChanged();
}
// What the power costs comes off Focus, once, and never to below 1.
function mmrRollPay() {
  const d = mmrLiveRoll();
  if (!d || !d.cost || d.costPaid || !mmrIsHeroRoll()) return;
  if (mmrPoolNow(S.char, 'focus') - d.cost.n < 1) return;
  if (!mmrPoolWrite('focus', mmrPoolNow(S.char, 'focus') - d.cost.n)) return;
  d.costPaid = true;
  mmrPoolChanged();
}
function mmrRollMomentum() {
  const d = mmrLiveRoll(), s = mmrSoloGauge();
  if (!d || !d.ultimate || d.momentum || !s) return;
  const full = s.g.m + s.g.p + 1 >= s.g.size;
  const mark = { type: 'gauge', side: 'm', emoji: '⚡',
    title: 'Momentum' + (full ? ' — the gauge is full' : ''),
    body: 'An ultimate Fantastic success: ' + (d.label || 'd616') + '.', date: logToday() };
  S.notes.splice(logIssueEnd(s.bi), 0, mark);
  if (typeof logNoteAdded === 'function') logNoteAdded(mark);
  d.momentum = true;
  save(); sysRefreshRoll();
}
// Rolls stay out of the log unless one is worth keeping.
function mmrRollLogTitle(d) { return (d.label || 'd616') + ': ' + d.total + (d.degree ? ' — ' + d.degree.name : ''); }
// The entry the live roll was logged as, kept by reference and not on the roll: the roll
// is saved, and an entry inside it would be saved twice.
let _mmrLogged = null;
function mmrRollLog() {
  const d = mmrLiveRoll();
  if (!d || d.logged) return;
  S.notes = S.notes || [];
  const note = { type: 'supplemental', emoji: '🎲', title: mmrRollLogTitle(d),
    body: mmrRollText(d), date: (typeof logToday === 'function') ? logToday() : '' };
  S.notes.push(note);
  if (typeof logNoteAdded === 'function') logNoteAdded(note);
  _mmrLogged = note;
  d.logged = true;
  save(); sysRefreshRoll();
}
// A logged roll that is then rerolled: the entry says what the roll came to, so it is
// rewritten. When the entry cannot be found any more (deleted, or the page was reloaded),
// the roll simply becomes loggable again.
function mmrRollRelog(d) {
  if (!d || !d.logged) return;
  const was = _mmrLogged;
  const note = was ? (S.notes || []).filter(n => n === was || (was.id && n && n.id === was.id))[0] : null;
  if (!note) { d.logged = false; _mmrLogged = null; return; }
  note.title = mmrRollLogTitle(d);
  note.body = mmrRollText(d);
  _mmrLogged = note;
  if (typeof logNoteChanged === 'function') logNoteChanged(note, { title: note.title, body: note.body });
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
