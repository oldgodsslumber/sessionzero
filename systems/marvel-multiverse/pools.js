// systems/marvel-multiverse/pools.js — what is left of Health, Focus and Karma.
//
// The sheet says how much a character HAS: Health 90, Focus 60, Karma 3. This says how
// much of it is left right now, and it is kept beside the sheet (ch.blocks.pools), never
// on it: taking a punch is not an edit to who you are. A pool that is absent is full, so a
// character nobody has hurt carries nothing extra, and own.js's mmrCarryPools — which moves
// a pool when a suit changes its maximum — has nothing to do for one that was never touched.
//
// Health and Focus go below zero by the rules (Core p. 34): under 1 Health is unconscious,
// at minus the maximum it is killed; at 0 Focus demoralized, at minus the maximum shattered.
// So there is no floor here, only the ceiling. Karma is a count and stops at zero.

const MMR_POOL_LABEL = { health: 'Health', focus: 'Focus', karma: 'Karma' };

function mmrPoolMax(ch, k) {
  const e = (typeof mmrEffective === 'function') ? mmrEffective(ch) : null;
  return e ? (Number(e[k]) || 0) : 0;
}
function mmrPoolNow(ch, k) {
  const p = ch && ch.blocks && ch.blocks.pools;
  const max = mmrPoolMax(ch, k);
  if (!(p && typeof p[k] === 'number' && !isNaN(p[k]))) return max;
  // A maximum edited down under what was left cannot leave more than the maximum. Karma
  // is not capped: a Narrator may hand a point out.
  return k === 'karma' ? p[k] : Math.min(p[k], max);
}
// Null clears it, which is "full". Never an undefined: this is saved and synced.
function mmrPoolWrite(k, n) {
  const ch = (typeof S !== 'undefined' && S) ? S.char : null;
  if (!ch || !MMR_POOL_LABEL[k] || typeof mmrIsOwned !== 'function' || !mmrIsOwned(ch)) return false;
  ch.blocks = ch.blocks || {};
  ch.blocks.pools = ch.blocks.pools || {};
  const v = n === null ? null : Math.round(Number(n));
  if (v === null || isNaN(v)) { delete ch.blocks.pools[k]; return true; }
  if (k === 'karma') { ch.blocks.pools[k] = Math.max(0, v); return true; }
  const max = mmrPoolMax(ch, k);
  if (v >= max) delete ch.blocks.pools[k]; else ch.blocks.pools[k] = v;
  return true;
}
// The state a pool's number puts the character in, in the book's words. '' when fine.
function mmrPoolStatus(k, now, max) {
  if (k === 'health' && now < 1) return (max > 0 && now <= -max) ? 'Killed' : 'Unconscious';
  if (k === 'focus' && now <= 0) return (max > 0 && now <= -max) ? 'Shattered' : 'Demoralized: trouble on all actions';
  return '';
}
// Paint the numbers where they show, without redrawing the sheet: a redraw would throw
// away the roll result sitting on it, and the amount somebody is halfway through typing.
function mmrPoolPaint() {
  if (typeof document === 'undefined' || typeof S === 'undefined' || !S) return;
  const ch = S.char;
  Object.keys(MMR_POOL_LABEL).forEach(k => {
    const now = mmrPoolNow(ch, k), max = mmrPoolMax(ch, k);
    const st = mmrPoolStatus(k, now, max);
    [].slice.call(document.querySelectorAll('[data-mmr-pool="' + k + '"]')).forEach(el => {
      el.textContent = String(now);
      el.classList.toggle('is-down', !!st);
    });
    [].slice.call(document.querySelectorAll('[data-mmr-status="' + k + '"]')).forEach(el => { el.textContent = st; });
  });
  // Karma's own marker, from before Health and Focus were tracked.
  [].slice.call(document.querySelectorAll('[data-mmr-karma]')).forEach(el => { el.textContent = String(mmrPoolNow(ch, 'karma')); });
}
function mmrPoolChanged() {
  if (typeof save === 'function') save();
  mmrPoolPaint();
  // The roll card counts Karma on a button and offers what a pool can take.
  if (typeof sysRefreshRoll === 'function') sysRefreshRoll();
}
function mmrPoolAdd(k, delta) {
  const d = Math.round(Number(delta));
  if (!d || isNaN(d)) return false;
  if (!mmrPoolWrite(k, mmrPoolNow(S.char, k) + d)) return false;
  mmrPoolChanged();
  return true;
}
// The tracker's two buttons. The amount is typed, because one tap at a time cannot take
// 53 points of damage off a Health of 90; an empty box is 1.
function mmrPoolApply(k, sign) {
  const el = document.getElementById('mmr-amt-' + k);
  // Whole numbers only. "2.5" or "-5" is refused where it stands, not read as 25 or 5.
  const raw = el ? String(el.value).trim() : '';
  if (raw && !/^\d{1,6}$/.test(raw)) { if (el) { el.classList.add('is-bad'); el.select && el.select(); } return; }
  if (el) el.classList.remove('is-bad');
  const amount = raw ? parseInt(raw, 10) : 1;
  if (!amount) return;
  if (mmrPoolAdd(k, sign < 0 ? -amount : amount) && el) el.value = '';
}
function mmrPoolReset(k) {
  if (!mmrPoolWrite(k, null)) return;
  mmrPoolChanged();
}

// ─── Karma, by the names the dice use ────────────────────────────────────────
function mmrKarmaMax(ch) { return mmrPoolMax(ch, 'karma'); }
function mmrKarmaNow(ch) { return mmrPoolNow(ch, 'karma'); }
function mmrKarmaAdd(delta) {
  if (!mmrPoolWrite('karma', mmrPoolNow(S.char, 'karma') + delta)) return;
  mmrPoolChanged();
}
// A decent night's sleep (Core p. 20).
function mmrKarmaReset() { mmrPoolReset('karma'); }
// One point, if there is one. No save here: the roll that asked saves.
function mmrKarmaTake() {
  const now = mmrPoolNow(S.char, 'karma');
  if (now < 1 || !mmrPoolWrite('karma', now - 1)) return false;
  mmrPoolPaint();
  return true;
}
