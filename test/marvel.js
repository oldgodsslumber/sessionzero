// Marvel Multiverse: the pack's own checks. M0 only proves it boots as itself.
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { loadAppHTML, waitReady } = require('./loadapp');

const ROOT = path.join(__dirname, '..');
const ENTRY = 'marvel/index.html';
// Every book on the shelf: its profiles counted off the page, and the printed pages its
// profiles chapter runs over. A new book is one line here.
const BOOKS = {
  core: { n: 128, pages: [134, 261] },
  spiderverse: { n: 97, pages: [156, 252] },
  xmen: { n: 82, pages: [174, 255] },
  avengers: { n: 88, pages: [166, 253] },
  secretwars: { n: 50, pages: [204, 253] },
};
const TOTAL = Object.keys(BOOKS).reduce((t, k) => t + BOOKS[k].n, 0);
const fails = [], ok = [];
function check(name, fn) {
  try {
    const r = fn();
    if (r === false) fails.push(name + ' -> false');
    else if (typeof r === 'string') fails.push(name + ' -> ' + r);
    else ok.push(name);
  } catch (e) { fails.push(name + ' -> ' + e.message); }
}

(async () => {
  const errs = [];
  const vc = new VirtualConsole().on('jsdomError', e => errs.push(e.message));
  const dom = new JSDOM(loadAppHTML(ENTRY), {
    runScripts: 'dangerously', pretendToBeVisual: true,
    url: 'http://localhost/' + ENTRY, virtualConsole: vc,
  });
  await waitReady(dom.window);
  const ev = s => dom.window.eval(s);

  check('the entry page activates this pack', () =>
    ev('SYS.id') === 'marvel-multiverse' || 'active pack is ' + ev('SYS.id'));
  check('it boots cold with no errors', () =>
    !errs.length || 'errors: ' + JSON.stringify(errs));

  // Through the first-run screen, as a player does. Calling createUniverse() here leaves
  // the save unattached to any universe, so the roster never persists and tests lie.
  const gateInput = dom.window.document.getElementById('uni-name');
  check('a cold start asks for a universe', () => !!gateInput || 'no gate');
  check('the first screen says which game this is and what comes next', () => {
    const t = dom.window.document.getElementById('universe-modal').textContent;
    return (/Marvel Universe/.test(t) && new RegExp(TOTAL + ' official characters').test(t)) || t.slice(0, 160);
  });
  check('it wears its own look, not the comic book default', () => {
    const css = fs.readFileSync(path.join(ROOT, 'core/shell.css'), 'utf8');
    const theme = dom.window.document.documentElement.getAttribute('data-theme');
    return (theme === 'multiverse' && css.indexOf('html[data-theme="multiverse"]{') >= 0) || 'theme ' + theme;
  });
  gateInput.value = 'Test Earth';
  gateInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  [...dom.window.document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Create Universe')[0]
    .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  check('the universe is real and the save belongs to it', () =>
    (ev('currentUniverse().name') === 'Test Earth' && ev('S.universeId') === ev('currentUniverse().id')) || 'unbound');
  check('a universe opens with a blank hero and no errors', () =>
    (ev('!!S.char') && !errs.length) || 'errors: ' + JSON.stringify(errs));
  // What a returning player boots from, taken before anybody has been played.
  const storageNow = () => JSON.parse(ev('JSON.stringify(Object.assign({},localStorage))'));
  const reboot = async stored => {
    const again = new JSDOM(loadAppHTML(ENTRY), {
      runScripts: 'dangerously', pretendToBeVisual: true,
      url: 'http://localhost/' + ENTRY, virtualConsole: new VirtualConsole(),
      beforeParse(w) { Object.keys(stored).forEach(k => w.localStorage.setItem(k, stored[k])); },
    });
    await waitReady(again.window);
    const d = again.window.document;
    return {
      page: d.querySelector('.page.active').id,
      open: [...d.querySelectorAll('.modal-overlay.open')].map(m => m.id),
      name: again.window.eval('S.char&&S.char.name'),
    };
  };
  const freshTable = storageNow();
  check('a table with nobody in play opens on its empty cast, with the way to add somebody', () => {
    const d = dom.window.document, active = d.querySelector('.page.active');
    const tabs = [...d.querySelectorAll('#npcs-content .npc-tab')].map(t => t.textContent);
    const add = [...d.querySelectorAll('#npcs-content button')].filter(b => /Add a character/.test(b.textContent))[0];
    const lit = d.querySelector('#npcs-content .npc-tab.active');
    // Everybody the books print is behind the button, not on the page.
    return (active.id === 'page-npcs' && tabs.join() === 'Cast,Items,Vehicles' && lit && lit.textContent === 'Cast' && !!add
      && !d.getElementById('mmr-official-list') && /Nobody is in play yet/.test(d.getElementById('npcs-content').textContent))
      || active.id + ' / ' + tabs.join() + ' / add ' + !!add;
  });
  check('the blank sheet points at the characters rather than dead-ending', () => {
    ev("showTab('hero')");
    const btn = [...dom.window.document.querySelectorAll('#hero-sheet button')]
      .filter(b => /official characters/.test(b.textContent))[0];
    if (!btn) return 'no way to the characters on the sheet';
    btn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    return dom.window.document.querySelector('.page.active').id === 'page-npcs' || 'the button went nowhere';
  });

  // Every tab, read as a player reads it. Another game's words here are how this pack
  // first shipped: a strip about Mobs, salvage and pets above every page. Run before any
  // card is opened, so a character's own prose can't trip it.
  const FOREIGN = /Mob DR|salvage|pet Ranks|\bCrawl|\bFloor\b|Campaign Log|Series Tone|Unenhanced/i;
  ev("window.__tabs=[].slice.call(document.querySelectorAll('#nav .nb')).map(function(n){return n.id.replace(/^nb-/,'')}).filter(function(id){return document.getElementById('page-'+id)})");
  ev('window.__tabs').forEach(tab => {
    check('the ' + tab + ' tab has none of the other games\' words', () => {
      ev('showTab(' + JSON.stringify(tab) + ')');
      const doc = dom.window.document;
      const seen = doc.getElementById('page-' + tab).textContent + ' ' + doc.getElementById('floor-strip').textContent;
      const hit = FOREIGN.exec(seen);
      return !hit || JSON.stringify(seen.slice(Math.max(0, hit.index - 30), hit.index + 30));
    });
  });
  check('this game has no floor: no strip, and no "Issue 3" on the sheet', () => {
    ev("showTab('hero')");
    const doc = dom.window.document;
    if (doc.getElementById('floor-strip').innerHTML !== '') return 'the strip is drawn';
    return !/Issue \d/.test(doc.getElementById('hero-sheet').textContent) || 'the sheet names a floor';
  });
  check('the Log breaks by Issue', () => {
    ev("showTab('notes')");
    return /NEW ISSUE/.test(dom.window.document.getElementById('notes-content').textContent) || 'no such button';
  });
  // An empty log hides most of its words.
  check('a Log with entries in it, and its print row, are in this game\'s words too', () => {
    ev("S.notes.push({type:'issue_break',title:''},{id:'n1',type:'main',text:'x',ts:1});renderNotes();");
    const doc = dom.window.document;
    const log = doc.getElementById('notes-content').textContent;
    ev("showTab('print')");
    const print = doc.getElementById('print-content').textContent;
    ev("S.notes=[];save();showTab('hero');");
    const hit = FOREIGN.exec(log + ' ' + print);
    if (hit) return 'found ' + hit[0];
    return (/Issue Log/.test(log) && /Issue log/.test(print)) || log.slice(0, 120);
  });
  // ── solo issues and the Climax Gauge (Solo Rules pp. 17-18) ─────────────────
  const notesEl = () => dom.window.document.getElementById('notes-content');
  const clickText = (sel, text) => {
    const b = [...notesEl().querySelectorAll(sel)].filter(x => x.textContent.trim() === text)[0];
    if (!b) throw new Error('no ' + sel + ' "' + text + '"');
    b.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  };
  const pickMode = v => { const r = notesEl().querySelector('input[name="iss-mode"][value="' + v + '"]'); r.checked = true; r.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  const gaugeNow = () => ev("JSON.stringify(logGauge(logLastBreak()))");
  check('a new Issue asks solo or group, and will not start until you pick', () => {
    ev("S.notes=[];save();showTab('notes');renderNotes()");
    clickText('button', '▶ NEW ISSUE');
    const asked = /Who is playing it\?/.test(notesEl().textContent) && notesEl().querySelectorAll('input[name="iss-mode"]').length === 2;
    const sizeHidden = notesEl().querySelector('#iss-gauge-row').style.display === 'none';
    clickText('button', 'Start Issue');
    const refused = ev('S.notes.length') === 0 && /Pick solo or group/.test(notesEl().textContent);
    pickMode('solo');
    const sizeShown = notesEl().querySelector('#iss-gauge-row').style.display === '';
    clickText('button', 'Start Issue');
    const brk = ev('JSON.stringify(S.notes[0])');
    return (asked && sizeHidden && refused && sizeShown && brk === JSON.stringify({ type: 'issue_break', title: 'Issue 1', mode: 'solo', gaugeSize: 7 }))
      || JSON.stringify({ asked, sizeHidden, refused, sizeShown, brk });
  });
  check('a solo Issue shows the Climax Gauge: seven boxes, Momentum from the left, Pressure from the right', () => {
    const card = notesEl().querySelector('.cg-card');
    if (!card) return 'no gauge card';
    const boxes = card.querySelectorAll('.cg-box').length;
    notesEl().querySelector('#cg-why').value = 'Beat the henchmen';
    clickText('button', '+ Momentum');
    clickText('button', '+ Pressure');
    const track = [...notesEl().querySelectorAll('.cg-card .cg-box')].map(b => b.classList.contains('cg-on-m') ? 'M' : b.classList.contains('cg-on-p') ? 'P' : '.').join('');
    const marks = ev("JSON.stringify(S.notes.filter(function(e){return e.type==='gauge'}).map(function(e){return [e.side,e.title,e.body]}))");
    return (boxes === 7 && track === 'M.....P' && marks === JSON.stringify([['m', 'Momentum', 'Beat the henchmen'], ['p', 'Pressure', '']])
      && /Beat the henchmen/.test(notesEl().textContent) && /Climax Gauge/.test(notesEl().textContent)) || JSON.stringify({ boxes, track, marks });
  });
  check('full with more Pressure, the gauge says so, points to the /ALERT tables, and takes no more marks', () => {
    ['+ Momentum', '+ Pressure', '+ Momentum', '+ Pressure', '+ Pressure'].forEach(t => clickText('button', t));
    const g = gaugeNow();
    const t = notesEl().querySelector('.cg-card').textContent;
    const noButtons = !/\+ Momentum/.test(t);
    const last = ev("S.notes[S.notes.length-1].title");
    return (g === JSON.stringify({ size: 7, m: 3, p: 4, full: true }) && /more Pressure/.test(t) && /VERIFY\/ALERT/.test(t) && /Solo Rules p\. 6/.test(t)
      && noButtons && last === 'Pressure — the gauge is full') || JSON.stringify({ g, noButtons, last, t: t.slice(0, 200) });
  });
  check('tapping a filled box takes back that side’s last mark, entry and all', () => {
    const before = ev("S.notes.length");
    notesEl().querySelector('.cg-card button.cg-on-p').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    const g = gaugeNow();
    return (g === JSON.stringify({ size: 7, m: 3, p: 3, full: false }) && ev("S.notes.length") === before - 1 && /\+ Momentum/.test(notesEl().textContent)) || g;
  });
  check('full with more Momentum, the climax is on the hero’s terms; export and print carry the score', () => {
    clickText('button', '+ Momentum');
    const t = notesEl().querySelector('.cg-card').textContent;
    const iss = ev("JSON.stringify(parseIssues(S.notes).map(function(g){return logGaugeSummary(g.brk,g.entries)}))");
    ev("showTab('print')");
    const print = ev("prLogHTML('l0')");
    ev("showTab('notes')");
    return (/more Momentum/.test(t) && /on their own terms/.test(t) && iss === JSON.stringify(['Climax Gauge: Momentum 4 · Pressure 3 of 7 — climax on the hero’s terms'])
      && /Momentum 4 · Pressure 3 of 7/.test(print)) || JSON.stringify({ iss, print: print.slice(0, 200) });
  });
  check('a group Issue has no gauge, and the solo one before it keeps its small gauge on its banner', () => {
    clickText('button', '▶ NEW ISSUE');
    pickMode('group');
    clickText('button', 'Start Issue');
    const card = !!notesEl().querySelector('.cg-card');
    const chips = [...notesEl().querySelectorAll('.log-mode')].map(c => c.textContent).sort().join(',');
    const mini = notesEl().querySelectorAll('.cg-mini').length;
    const brk = ev("JSON.stringify(S.notes[S.notes.length-1])");
    return (!card && chips === 'Group,Solo' && mini === 1 && brk === JSON.stringify({ type: 'issue_break', title: 'Issue 2', mode: 'group', gaugeSize: 0 }))
      || JSON.stringify({ card, chips, mini, brk });
  });
  check('editing an Issue can turn its gauge off, and nothing saved is undefined', () => {
    const i = ev("S.notes.map(function(e){return e.type}).indexOf('issue_break')");
    ev('editIssue(' + i + ')');
    notesEl().querySelector('#iss-size-in').value = '0';
    clickText('button', 'Save');
    const off = ev("JSON.stringify(logGauge(" + i + "))") === 'null';
    const undef = ev("(function(){var bad=0;(function walk(o){if(o===undefined){bad++;return;}if(o&&typeof o==='object')Object.keys(o).forEach(function(k){walk(o[k])});})(S.notes);return bad;})()");
    return (off && undef === 0) || JSON.stringify({ off, undef });
  });
  check('a game without solo issues keeps the old prompt and stores no mode', () => {
    const r = ev("(function(){var was=SYS.soloIssues,p=window.prompt,sa=window.showAddEntry;try{SYS.soloIssues=null;window.prompt=function(){return 'Plain'};window.showAddEntry=function(){};S.notes=[];addIssueBreak();return JSON.stringify(S.notes)}finally{SYS.soloIssues=was;window.prompt=p;window.showAddEntry=sa;}})()");
    ev("S.notes=[];save();showTab('hero')");
    return r === JSON.stringify([{ type: 'issue_break', title: 'Plain' }]) || r;
  });

  // The shared tracker read a Daring Comics field, and undefined wedges every Firebase save.
  check('starting a conflict names the hero and leaves nothing undefined', () => {
    ev('startConflict()');
    const first = ev('S.conflict.turnOrder[0]');
    const name = first && first.name;
    ev("S.conflict={active:false,zones:[],turnOrder:[],currentTurn:0,round:1,log:[]};save();");
    return (typeof name === 'string' && name.length > 0) || 'name is ' + name;
  });

  check('the sheet shows the six abilities, in M.A.R.V.E.L. order', () => {
    const page = dom.window.document.getElementById('hero-sheet').textContent;
    const at = ['Melee', 'Agility', 'Resilience', 'Vigilance', 'Ego', 'Logic'].map(n => page.indexOf(n));
    return (at.every(i => i >= 0) && at.every((v, i) => !i || v > at[i - 1])) || 'found at ' + at.join(',');
  });

  check('it speaks its own words', () => {
    const want = { hero: 'Hero', team: 'Team', region: 'Location', logBreak: 'Issue', gm: 'Narrator' };
    const bad = Object.keys(want).filter(k => ev('lex(' + JSON.stringify(k) + ')') !== want[k]);
    return !bad.length || 'wrong: ' + bad.join(', ');
  });

  // ── the official characters ────────────────────────────────────────────────
  const profiles = ev('MMR_PROFILES');
  const byName = n => profiles.filter(p => p.name === n)[0];

  // Each book's profiles, each row marked with its book (none = core), so a page number
  // always says whose page it is.
  check('every book\'s profiles are present, once each', () => {
    const ids = new Set(profiles.map(p => p.id));
    const got = Object.keys(BOOKS).map(k => k + ' ' + profiles.filter(p => (p.book || 'core') === k).length);
    const want = Object.keys(BOOKS).map(k => k + ' ' + BOOKS[k].n);
    return (got.join() === want.join() && ids.size === TOTAL && profiles.length === TOTAL) || got.join(', ') + '; ' + ids.size + ' ids';
  });
  check('every profile has every number, and a page in its book\'s profiles chapter', () => {
    const bad = [];
    profiles.forEach(p => {
      const [lo, hi] = BOOKS[p.book || 'core'].pages;
      // Rank X (Secret Wars) prints no numbers at all, and says so with the letter.
      if (p.rankX) {
        if (p.rank !== 'X' || ['health', 'focus', 'abilities', 'damage'].some(k => k in p)) bad.push(p.name + ' (Rank X) has numbers');
        if (!(p.page >= lo && p.page <= hi)) bad.push(p.name + ' page ' + p.page);
        return;
      }
      const nums = [p.rank, p.health, p.focus, p.init, p.karma, p.healthDR, p.focusDR];
      ['melee', 'agility', 'resilience', 'vigilance', 'ego', 'logic'].forEach(a =>
        nums.push(p.abilities[a].score, p.abilities[a].def, p.abilities[a].check));
      ['melee', 'agility', 'ego', 'logic'].forEach(a => nums.push(p.damage[a].mult, p.damage[a].ability));
      if (nums.some(n => typeof n !== 'number')) bad.push(p.name);
      if (!(p.page >= lo && p.page <= hi)) bad.push(p.name + ' page ' + p.page);
      if (!(p.rank >= 1 && p.rank <= 6)) bad.push(p.name + ' rank ' + p.rank);
    });
    return !bad.length || bad.join(', ');
  });
  // Read off the page by eye. The corrected printing (2026-12) fixed Iron Man's, Baron Zemo's
  // and Thanos's arithmetic; where the book still disagrees with itself, its number stands.
  check('known answers from the scans', () => {
    const want = [
      ['Hulk (Bruce Banner)', p => [p.rank, p.health, p.healthDR, p.focus, p.focusDR, p.abilities.melee.score, p.abilities.melee.check, p.damage.melee.mult].join(), '6,270,-3,150,-2,9,13,10'],
      ['Spider-Man (Peter Parker)', p => [p.rank, p.health, p.focus, p.init, p.initEdge, p.abilities.agility.def, p.abilities.logic.check, p.karma].join(), '4,90,90,3,true,19,5,4'],
      ['Iron Man (Tony Stark)', p => [p.health, p.focus, p.healthDR].join(), '90,90,-2'],
      ['Baron Zemo (Helmut Zemo)', p => [p.health, p.abilities.resilience.score].join(), '60,2'],
      ['Thanos', p => [p.rank, p.focus, p.focusDR, p.karma, p.kind].join(), '6,120,-3,0,villain'],
      ['Echo', p => String(p.abilities.vigilance.def), '12'],
      ['Doctor Strange', p => [p.damage.ego.mult, p.abilities.ego.check].join(), '10,13'],
    ];
    const bad = want.filter(([n, f, v]) => !byName(n) || f(byName(n)) !== v)
      .map(([n, f, v]) => n + ': ' + (byName(n) ? f(byName(n)) : 'missing') + ' wanted ' + v);
    return !bad.length || bad.join(' | ');
  });
  check('labels and powers came through whole', () => {
    const p = byName('Doctor Strange');
    const names = p.powers.map(x => x.name);
    const hulk = byName('Hulk (Bruce Banner)');
    if (!names.includes('Discipline 4') || !names.includes('Mists of Morpheus')) return names.join(', ');
    if (!hulk.traits.includes('Big (Reach 2)')) return hulk.traits.join(', ');
    return p.traits.includes('Combat Reflexes') || p.traits.join(', ');
  });
  // A Rank X being has its Standard Behavior where everyone else has a Personality.
  check('every profile has a History and a Personality', () => {
    const bad = profiles.filter(p => p.history.length < 60 || (p.rankX ? p.behavior : p.personality).length < 30).map(p => p.name);
    return !bad.length || bad.join(', ');
  });
  check('the prose reads as prose', () => {
    const bad = [];
    profiles.forEach(p => {
      const t = p.history + ' ' + (p.personality || p.behavior);
      // A lost space after a full stop, a word broken at a line end, a mis-cased OCR slip.
      const m = /[a-z]\.[A-Z][a-z]|[a-z]-\s[a-z]|\bNYc\b|\bTChalla\b|\.\.|"\s*"/.exec(t);
      if (m) bad.push(p.name + ': ' + t.slice(Math.max(0, m.index - 15), m.index + 15));
      if ((t.match(/"/g) || []).length % 2) bad.push(p.name + ': unbalanced quotes');
    });
    return !bad.length || bad.join(' | ');
  });
  check('known prose from the scans, including line-end hyphens and paragraphs', () => {
    const hulk = byName('Hulk (Bruce Banner)'), bull = byName('Bullseye');
    if (!/an unstoppable monster brought out by the scientist's own rage\./.test(hulk.history)) return 'Hulk history: ' + hulk.history.slice(0, 300);
    if (hulk.history.split('\n\n').length !== 2) return 'Hulk paragraphs: ' + hulk.history.split('\n\n').length;
    if (!/^Banner suffers from dissociative identity disorder\./.test(hulk.personality)) return 'Hulk: ' + hulk.personality.slice(0, 80);
    if (!/eventually resurfacing in New York as Bullseye/.test(bull.history)) return 'Bullseye: ' + bull.history.slice(0, 240);
    return /^Bullseye is a madman who enjoys killing above all else\./.test(bull.personality) || bull.personality.slice(0, 80);
  });
  check('a rules section stays out of the Personality above it', () => {
    const e = byName('Emma Frost').personality, n = byName('Sub-Mariner (Namor)').personality;
    return (!/crystalline|slash/i.test(e) && !/Atlantean\. This combination/.test(n)) || 'leaked';
  });
  check('a character can carry a second form, as printed', () =>
    /Crystalline/.test(byName('Emma Frost').formNote) || 'no note');

  // The X-Men Expansion, read off its page images (tools/make-xmen-overrides.mjs says why
  // each correction is there).
  check('[x-men] known answers from the scans', () => {
    const want = [
      ['Dazzler', p => [p.book, p.page, p.abilities.ego.score, p.realName].join(), 'xmen,195,7,Alison "Ali" Blaire'],
      ['Fantomex', p => [p.abilities.logic.check, p.damage.logic.ability].join(), '1,1'],
      ['Black Priestess', p => p.realName, 'Selene Gallio'],
      ['Moira MacTaggert', p => p.page, 224],
      ['Cassandra Nova', p => p.origin, 'Mutant; Monstrous: Mummudrai'],
    ];
    const bad = want.filter(([n, f, v]) => !byName(n) || f(byName(n)) !== v)
      .map(([n, f, v]) => n + ': ' + (byName(n) ? f(byName(n)) : 'missing') + ' wanted ' + v);
    return !bad.length || bad.join(' | ');
  });
  check('[x-men] a power list with no heading of its own keeps the set the note gives it', () => {
    const c = byName('Cable');
    const tele = c.powers.filter(x => x.set === 'Teleportation').map(x => x.name);
    return (['Blink', 'Teleport 2', 'Teleport Object', 'Teleport Together', 'Teleportal'].every(n => tele.includes(n))
      && /Graymalkin/.test(c.formNote)) || tele.join(', ');
  });
  // A name two books both print ships twice (different write-ups); the later book's id
  // carries its key and alsoIn names the other. Spider-Verse reprints three core names, the
  // Avengers book three more (its Vision is the Young Avengers' Vision, Jonas: a different hero).
  check('a name two books print ships twice, marked, with distinct ids', () => {
    const marked = profiles.filter(p => p.alsoIn);
    const bad = marked.filter(p => !p.id.endsWith('-' + p.book) || !profiles.some(q => q !== p && q.name === p.name && (q.book || 'core') === p.alsoIn));
    const names = marked.map(p => p.name).sort().join(', ');
    return (!bad.length && names === "Black Panther (T'Challa), Ghost-Spider, Hawkeye (Clint Barton), Silk, Spider-Man (Miles Morales), Vision") || 'marked: ' + names + '; bad: ' + bad.map(p => p.id).join(', ');
  });

  // The Spider-Verse Expansion, a text PDF: its numbers come through exact, so most of
  // tools/make-spiderverse-overrides.mjs confirms what the page really prints.
  check('[spider-verse] known answers from the pages', () => {
    const sv = n => profiles.filter(p => p.name === n && p.book === 'spiderverse')[0];
    const want = [
      ['Venom', p => [p.health, p.focus, p.rank].join(), '60,90,4'],                 // printed so; the rules say 90/60
      ['Rek-Rap', p => [p.abilities.logic.score, p.damage.logic.ability].join(), '-1,-1'],
      ['Queen Goblin', p => p.realName, 'Ashley Kafka'],
      ['Spider-Man (Earth-6160)', p => p.tags.join('|'), 'Dependents: Richard and May Parker|Heroic|Secret Identity'],
      ['Silence', p => p.powers.filter(x => /^Iconic Weapon/.test(x.name)).map(x => /15 Focus\.\]$/.test(x.name)).join(), 'true'],
      ['White Rabbit', p => p.powers.map(x => x.name).includes('Fast Strikes') + ',' + p.powers.map(x => x.name).includes('Defense Stance'), 'true,true'],
      ['Kraven the Hunter (Last Son of Kraven)', p => p.page, 181],
    ];
    const bad = want.filter(([n, f, v]) => !sv(n) || f(sv(n)) !== v)
      .map(([n, f, v]) => n + ': ' + (sv(n) ? f(sv(n)) : 'missing') + ' wanted ' + v);
    return !bad.length || bad.join(' | ');
  });
  check('[spider-verse] the text PDF\'s ligatures and doubled lines leave no trace in the prose', () => {
    const bad = profiles.filter(p => p.book === 'spiderverse')
      .filter(p => /\bo en\b|\ba er\b|Kaf a|[A-Za-z]- [A-Z]|[\u0000-\u0009\u000b-\u001f\u0080-\u009f­]/.test(p.history + p.personality + p.realName + p.teams))
      .map(p => p.name);
    return !bad.length || bad.join(', ');
  });

  const doc = dom.window.document;
  dom.window.confirm = () => true;
  ev("showTab('npcs');renderNPCs();");
  const press = el => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  const tab = t => [...doc.querySelectorAll('.npc-tab')].filter(x => x.textContent === t)[0];
  const list = () => doc.getElementById('mmr-official-list');
  // The books' characters are behind the Cast page's Add button.
  const addBtn = () => [...doc.querySelectorAll('#npcs-content button')].filter(b => /Add a character/.test(b.textContent))[0];
  const openLibrary = () => { if (!list()) { press(tab('Cast')); press(addBtn()); } };
  openLibrary();

  check('the Add button opens every official character, with a way back, and the Cast tab stays lit', () =>
    (!tab('Official') && tab('Cast').classList.contains('active')
      && [...doc.querySelectorAll('#npcs-content button')].some(b => /Back to the cast/.test(b.textContent))
      && list() && list().querySelectorAll('.npc-card').length === TOTAL) || 'list not drawn');

  check('searching filters the list and leaves the search box alone', () => {
    const input = doc.querySelector('#npcs-content input');
    input.focus();
    input.value = 'spider-man';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    const n = list().querySelectorAll('.npc-card').length;
    const same = doc.activeElement === input && doc.contains(input);
    // Every Spider-Man in every book: the name, real name and teams are what it searches.
    const want = profiles.filter(p => (p.name + ' ' + (p.realName || '') + ' ' + (p.teams || '')).toLowerCase().indexOf('spider-man') >= 0).length;
    return (n === want && n > 3 && same) || n + ' cards (wanted ' + want + '), input kept: ' + same;
  });

  const openCard = name => press([...list().querySelectorAll('.npc-card-head')]
    .filter(h => h.querySelector('.npc-card-name').textContent === name)[0]);
  const actBtn = label => [...list().querySelectorAll('.npc-card-acts button')].filter(b => b.textContent.indexOf(label) === 0)[0];

  check('a card opens onto the full stat block', () => {
    openCard('Spider-Man (Peter Parker)');
    const t = list().textContent;
    // \s, not a space: the page reference is set with a non-breaking space so "p." and
    // the number cannot be split across a line.
    return (/Spider-Sense/.test(t) && /Combat Reflexes/.test(t) && /Core p\.\s237/.test(t)
      && /History/.test(t) && /Personality/.test(t) && /wisecracking/.test(t)) || t.slice(0, 200);
  });
  check('[x-men] the book filter narrows the list, and an X-Men card says whose page it is', () => {
    const sel = [...doc.querySelectorAll('#npcs-content select')].filter(s => [...s.options].some(o => o.value === 'xmen'))[0];
    if (!sel) return 'no book filter';
    // The search above left "spider-man" in the box; clear it for this, then put it back.
    const q = ev('_mmrOfficialQuery');
    ev("_mmrOfficialQuery='';mmrBookOfficial('xmen')");
    const n = list().querySelectorAll('.npc-card').length;
    openCard('Blob');
    const t = list().textContent;
    openCard('Blob');
    ev("mmrBookOfficial('')");
    const all = list().querySelectorAll('.npc-card').length;
    ev('_mmrOfficialQuery=' + JSON.stringify(q) + ';mmrRepaintOfficial()');
    return (n === BOOKS.xmen.n && all === TOTAL && /X-Men p\.\s185/.test(t)) || n + ' / ' + all + ' cards; ' + t.slice(0, 160);
  });

  const copies = () => ev('S.npcs.filter(n=>!n.fromHero).length');
  const before = copies();
  check('Add to table puts a copy on the roster', () => {
    press(actBtn('Add to table'));
    return copies() === before + 1 || 'copies on the roster: ' + copies();
  });
  const row = ev('S.npcs.filter(n=>!n.fromHero)[0]');
  check('the copy can sync: an id, and nothing undefined or nested', () => {
    if (!row.id) return 'no id';
    const bad = Object.keys(row).filter(k => row[k] === undefined || row[k] === null || typeof row[k] === 'object');
    return !bad.length || 'bad fields: ' + bad.join(', ');
  });
  check('the copy carries the story, so a Narrator can edit their own', () =>
    (/wisecracking/.test(row.personality) && row.history.length > 60) || 'no story on the row');
  check('it is filed under Heroes, and shows on the Cast page under that heading', () => {
    press([...doc.querySelectorAll('#npcs-content button')].filter(b => /Back to the cast/.test(b.textContent))[0]);
    const t = doc.getElementById('npcs-content').textContent;
    const heads = [...doc.querySelectorAll('#npcs-content .npc-group-h')].map(x => x.textContent.replace(/\s+/g, ' ').trim());
    return (!list() && heads.join() === 'Heroes 1' && /1 in play/.test(t)
      && /Spider-Man \(Peter Parker\)/.test(t) && /Rank 4/.test(t) && /Health 90/.test(t)) || heads.join() + ' / ' + t.slice(0, 200);
  });
  check('editing the copy leaves the book alone', () => {
    ev('S.npcs.filter(n=>!n.fromHero)[0].health=1;save();');
    return byName('Spider-Man (Peter Parker)').health === 90 || 'the book row changed';
  });
  check('a new entry made while on another tab is never filed under Official', () =>
    ev('npcFirstKind()') === 'hero' || ev('npcFirstKind()'));

  openLibrary();
  const playFromOfficial = name => {
    openLibrary();
    const input = doc.querySelector('#npcs-content input');
    input.value = name;
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    _openOnly(name);
    press(actBtn('Play as'));
  };
  const _openOnly = name => { if (!list().querySelector('.npc-card-acts')) openCard(name); };

  check('Play as Hero fills in the blank sheet a new table opens on', () => {
    const saves = ev('listSaves().length'), oldId = ev('currentSaveId');
    playFromOfficial('Spider-Man (Peter Parker)');
    if (ev('currentSaveId') !== oldId) return 'made a new save and stranded the blank one';
    if (ev('listSaves().length') !== saves) return 'saves ' + saves + ' -> ' + ev('listSaves().length');
    return ev('S.char.profile') === 'spider-man-peter-parker' || 'profile ' + ev('S.char.profile');
  });
  check('the sheet then shows them: abilities and the stat block', () => {
    const sheet = doc.getElementById('hero-sheet').textContent;
    const agi = ev('S.char.blocks.abilities.agility');
    return (agi === 7 && /Webslinging/.test(sheet) && /Health/.test(sheet)) || 'agility ' + agi + ' / ' + sheet.slice(0, 160);
  });
  check('playing a second one starts a new save and keeps the first', () => {
    const saves = ev('listSaves().length'), oldId = ev('currentSaveId');
    playFromOfficial('Storm');
    if (ev('currentSaveId') === oldId) return 'overwrote the first hero';
    if (ev('listSaves().length') !== saves + 1) return 'saves ' + saves + ' -> ' + ev('listSaves().length');
    return ev('S.char.profile') === 'storm' || 'profile ' + ev('S.char.profile');
  });
  check('a played hero reaches the roster by name, with their stats, and can sync', () => {
    const row = ev("S.npcs.filter(n=>n.fromHero&&n.profile==='spider-man-peter-parker')[0]");
    if (!row) return 'no mirror: ' + ev("JSON.stringify(S.npcs.map(n=>n.name))");
    if (row.name !== 'Spider-Man (Peter Parker)' || row.health !== 90) return row.name + ' health ' + row.health;
    const bad = Object.keys(row).filter(k => row[k] === undefined);
    return !bad.length || 'undefined: ' + bad.join(', ');
  });
  check('no unnamed row is left on the roster', () => {
    const names = ev('S.npcs.map(n=>n.name)');
    return !names.some(n => /^Unnamed/.test(n)) || names.join(', ');
  });
  check('nothing above threw', () => !errs.length || JSON.stringify(errs));

  // ─── what three playtests found: all of it was invisible to "the button worked" ──
  // Every check below failed before these fixes, with more than one save in play.
  check('[print] the preview builds once a second save exists', () => {
    ev('prLoadPrefs();prSelectAll&&prSelectAll()');
    const n = ev('_prSel.length');
    if (!n) return 'nothing selected';
    // This threw "SERIES_TONES is not defined" and the preview came out empty.
    const body = ev('(function(){try{return prBuildBody();}catch(e){return "THREW: "+e.message;}})()');
    return (typeof body === 'string' && !/^THREW/.test(body) && body.length > 500) || String(body).slice(0, 120);
  });
  check('[print] a hero sheet prints landscape by default, only the sheet turns, and the choice can be switched off', () => {
    const r = ev("(function(){prLoadPrefs();delete _prOpts.land;var d=prSheetLand();var body=prBuildBody();"
      + "var sheets=(body.match(/class=\"pg pr-sheet\"/g)||[]).length,pages=(body.match(/class=\"pg[ \"]/g)||[]).length;"
      + "var css=dcSheetCSS();_prOpts.land=false;var off=prSheetLand();delete _prOpts.land;"
      + "return [d,sheets>0,pages>sheets||pages===sheets,/@page wide\\{size:letter landscape/.test(css),/body\\.land>\\.pg\\.pr-sheet\\{page:wide\\}/.test(css),off,/class=\"pr-top\"/.test(body)];})()");
    return r.join() === 'true,true,true,true,true,false,true' || JSON.stringify(r);
  });
  check('[print] a heading is inside the block of its first entry, so it cannot end a column alone', () => {
    const body = ev('prBuildBody()');
    return !/<\/div><div class="pr-blk-t">[^<]*<\/div><div class="pr-blk">/.test(body) || 'a heading sits between blocks';
  });
  check('[print] the preview lays a sheet into real pages of two real columns', () => {
    // The columns used to be a CSS multi-column box, cut into pages however the browser
    // chose. The preview now cuts it itself. JSDOM has no layout, so heights here are
    // counted: a fixed size for each kind of piece, which is enough to prove the
    // arithmetic (order kept, nothing lost, nothing over the edge, both columns used).
    const html = ev("(function(){var keep=_prSel.slice(),land=_prOpts.land,cap='',o=window.open;"
      + "window.open=function(){return{document:{write:function(h){cap=h},close:function(){}},focus:function(){},print:function(){}}};"
      + "try{_prSel=[{k:'hero',id:'@self',d:'full'}];_prOpts.land=true;prOpenDoc();}finally{window.open=o;_prSel=keep;"
      + "if(land===undefined)delete _prOpts.land;else _prOpts.land=land;prSavePrefs();}return cap;})()");
    if (!/function pvFlow\(/.test(html)) return 'the preview carries no page flow';
    const names = s => (s.match(/<span class="pr-nm">[^<]*<\/span>/g) || []);
    const before = names(html.slice(0, html.indexOf('<scr' + 'ipt>')));
    if (before.length < 12) return 'too few entries to test with: ' + before.length;
    const sized = { 'pr-blk': 60, 'pr-keep': 60, 'pr-top': 250, 'pg-h': 30, 'pr-id': 30, 'pr-note': 30, 'pr-bg': 30, 'pr-cont': 30 };
    const fake = el => {
      for (const k of Object.keys(sized)) if (el.classList.contains(k)) return sized[k];
      const kids = [].slice.call(el.children).map(fake);
      if (el.classList.contains('pr-fl')) return Math.max(0, ...kids);
      return kids.reduce((a, b) => a + b, 0);
    };
    const perr = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => perr.push(e.message));
    const pd = new JSDOM(html, {
      runScripts: 'dangerously', virtualConsole: vc,
      beforeParse(win) {
        Object.defineProperty(win.HTMLElement.prototype, 'offsetHeight', { get() { return fake(this); } });
      },
    });
    const doc = pd.window.document;
    if (perr.length) return 'the preview script threw: ' + perr[0];
    const pages = [].slice.call(doc.querySelectorAll('body>.pg.pv-flowed'));
    if (pages.length < 2) return 'pages ' + pages.length;
    if (doc.querySelector('.pr-cols')) return 'a multi-column box is left';
    // Landscape: the whole page is the two columns, so the abilities lead the left one
    // and only the name lies across the top.
    if (!doc.querySelector('.pr-fc .pr-top')) return 'the top of a landscape sheet is not in a column';
    if (doc.querySelector('.pr-fc .pg-h')) return 'the title went into a column';
    if (doc.querySelectorAll('body>.pg.pr-sheet:not(.pv-flowed)').length) return 'the unflowed sheet is still there';
    const after = names(doc.body.innerHTML);
    if (after.join('|') !== before.join('|')) return 'entries lost or reordered: ' + before.length + ' -> ' + after.length;
    const H = Math.round((8.5 - 1) * 96) - 10;
    const over = pages.map(p => fake(p)).filter(h => h > H);
    if (over.length) return 'a page is over its height: ' + over.join(',');
    const lone = pages.filter(p => [].slice.call(p.querySelectorAll('.pr-fl')).some(r => !r.children[1].children.length && r.children[0].children.length > 1));
    if (lone.length) return 'a row with more than one entry left its right column empty';
    // Portrait, from the same document: the tick in the preview's own bar.
    doc.body.classList.remove('land');
    pd.window.pvReflow();
    const again = names(doc.body.innerHTML);
    if (again.join('|') !== before.join('|')) return 'reflowing lost entries: ' + again.length;
    if (doc.querySelector('.pr-fc .pr-top')) return 'a portrait sheet squeezed its top into a column';
    const tall = [].slice.call(doc.querySelectorAll('body>.pg.pv-flowed')).map(p => fake(p)).filter(h => h > Math.round(10 * 96) - 10);
    return !tall.length || 'a portrait page is over its height';
  });
  check('[print] a sheet that shares its page does not turn the page', () => {
    // Four cards, or two halves, to a sheet: only a section that IS the page is named
    // landscape, or the first card took a page of its own, the wrong way round.
    const css = ev('dcSheetCSS()');
    return (!/body\.land \.pg\.pr-sheet\{page:wide\}/.test(css) && /body\.land>\.pg\.pr-sheet\{page:wide\}/.test(css)) || 'any nested sheet still turns';
  });
  check("[print] a teammate's hero prints what its row holds, not an unnamed blank", () => {
    const r = ev("(function(){var keep=_prSel.slice();var row=Object.assign(mmrHeroRow(S.char),{id:'t-mate',heroId:'t-mate-h',fromHero:true,remoteOwner:'u2',name:'Teammate Hero'});"
      + "S.npcs.push(row);var body='';try{_prSel=[{k:'player',id:'t-mate',d:'full'}];body=prBuildBody();}finally{_prSel=keep;S.npcs.splice(S.npcs.indexOf(row),1);}return body;})()");
    if (/Unnamed|No Hero yet/.test(r)) return 'still the blank sheet';
    return /Teammate Hero/.test(r) || r.slice(0, 160);
  });
  check('[print] a hero can print as powers, traits and tags alone, with each rule written out', () => {
    const r = ev("(function(){var keep=_prSel.slice();var out={};try{"
      + "var cats=prCatalog();out.hero=cats.filter(function(c){return c.key==='hero'})[0].dens.join();"
      + "out.label=prDensLabel('rules');_prSel=[{k:'hero',id:'@self',d:'rules'}];out.body=prBuildBody();"
      + "var e=mmrEffective(S.char);out.traits=e.traits.length;out.tags=e.tags.length;out.powers=e.powers.length;out.one=mmrPowerRule(e.powers[0].name).name;"
      + "_prSel=[{k:'hero',id:'@self',d:'full'}];out.full=prBuildBody();"
      + "}finally{_prSel=keep;}return out;})()");
    if (!/rules/.test(r.hero)) return 'not offered for the hero: ' + r.hero;
    if (!/Powers, traits/.test(r.label)) return 'label ' + r.label;
    const b = r.body;
    if (!/class="pg pr-sheet"/.test(b) || !/class="pr-cols"/.test(b)) return 'not a sheet page of columns';
    if (/pr-top|pr-band|pr-vband|pr-bg|pr-note|pr-id"/.test(b)) return 'the stat block came along';
    if (/>History<|>Personality<|>Origin<|From later books/.test(b)) return 'more than powers, traits and tags';
    if (!r.powers || !r.traits || !r.tags) return 'this hero cannot test it: ' + [r.powers, r.traits, r.tags].join();
    for (const t of ['Powers', 'Traits', 'Tags', r.one]) if (b.indexOf('>' + t + '<') < 0) return 'missing ' + t;
    // every entry carries its rule, which is the point of the page
    const entries = (b.match(/<div class="pr-blk">/g) || []).length, withText = (b.match(/<div class="pr-sub">[^<]{20,}/g) || []).length;
    if (entries < r.traits + r.tags + r.powers) return 'too few entries: ' + entries;
    if (withText < entries - 4) return 'entries without their rule: ' + (entries - withText);
    // and the full sheet is what it was: the split of the builder lost nothing
    for (const t of ['pr-top', '>Origin<', '>' + r.one + '<', 'class="pr-cols"']) if (r.full.indexOf(t) < 0) return 'the full sheet lost ' + t;
    return true;
  });
  check("[print] the rules-only page is not offered for a teammate's row, which holds names and no particulars", () => {
    const r = ev("(function(){var row=Object.assign(mmrHeroRow(S.char),{id:'t-mate2',heroId:'t-mate2-h',fromHero:true,remoteOwner:'u2',name:'Teammate'});"
      + "S.npcs.push(row);try{var c=prCatalog().filter(function(c){return c.key==='player'})[0];return c?c.dens.join():'none';}finally{S.npcs.splice(S.npcs.indexOf(row),1);}})()");
    return (r !== 'none' && !/rules/.test(r)) || r;
  });
  check('[print] the document is signed with this game, not another', () => {
    const name = ev('prGameName()');
    if (name !== 'Marvel Multiverse') return 'signed ' + name;
    const page = ev('prPage("T","","x")');
    return !/Daring Comics/.test(page) || 'page still says Daring Comics';
  });
  check('[print] one hero is not offered twice', () => {
    // The hero mirror in the universe roster IS the other save, so it used to
    // appear as both "Other heroes" and "Player heroes" and print twice.
    const cats = ev('prCatalog().map(c=>c.key).join(",")');
    if (!/slot/.test(cats)) return 'no other-save row to test: ' + cats;
    return !/player/.test(cats) || 'still mirrored as a teammate: ' + cats;
  });
  check('[print] its stored choices belong to this pack alone', () => {
    ev('prSavePrefs()');
    return (!!ev("localStorage.getItem('rpg:marvel-multiverse:print_prefs')")
      && !ev("localStorage.getItem('dc_print_prefs')")) || 'print prefs are not namespaced';
  });
  check('[log] Export builds a document instead of throwing', () => {
    ev("S.notes.push({id:'nx',type:'main',title:'T',body:'B',date:'2026.01.01'});");
    // exportLog() reached for Daring Comics' SKILLS, so the button was dead.
    const r = ev('(function(){var o=window.open,u=URL.createObjectURL,got=null;'
      + 'window.open=function(){return{document:{write:function(){},close:function(){}},focus:function(){},print:function(){},close:function(){}}};'
      + 'URL.createObjectURL=function(b){got=b;return "blob:x"};'
      + 'try{exportLog();return got?"ok":"no document";}catch(e){return "THREW: "+e.message;}'
      + 'finally{window.open=o;URL.createObjectURL=u;}})()');
    return r === 'ok' || r;
  });
  check('[sheet] a character out of the book has one Abilities display, and it is not an editor', () => {
    ev("showTab('hero')");
    const grids = ev('document.querySelectorAll(\'#hero-sheet [id^="blk-abilities"]\').length');
    if (grids) return 'the editable grid is still drawn beside the stat block';
    // Nothing on the sheet may write a stat while not in Edit mode.
    // The roller's own fields (a modifier, a target number) sit on the sheet and write
    // nothing to it, so they are not what this is looking for.
    return !ev("[].slice.call(document.querySelectorAll('#hero-sheet input[type=number]')).filter(function(i){return !i.closest('[data-roller]')}).length")
      || 'live number inputs outside Edit mode';
  });
  check('[sheet] your own character still gets the Abilities grid', () => {
    const b = ev("sysBlock('abilities')");
    if (!b) return 'no abilities block declared';
    return (ev("blockApplies(sysBlock('abilities'),{name:'Mine'})") === true
      && ev("blockApplies(sysBlock('abilities'),{name:'Storm',profile:'storm'})") === false)
      || 'the when() test does not distinguish a book character';
  });
  check('[codex] no other game\'s palettes are offered here', () => {
    if (ev('(SYS.themes||[]).length')) return 'this pack declares themes now — update this check';
    ev("showTab('wiki')");
    const h = ev("document.getElementById('wiki-content').innerHTML");
    if (/Classic Comics|Golden Age|Street Level|Dark &amp;? ?Gritty/.test(h)) return 'Daring Comics palettes are in the Codex';
    return !ev("document.querySelectorAll('.wiki-theme-strip .theme-swatch').length") || 'swatches with no themes declared';
  });
  check('[saves] renaming writes the field this pack actually reads', () => {
    const id = ev('currentSaveId');
    ev("(function(){var p=window.prompt;window.prompt=function(){return 'Renamed In Test'};try{renameSave(" + JSON.stringify(id) + ");}finally{window.prompt=p;}})()");
    const listed = ev('getSaveSummary(' + JSON.stringify(id) + ').name');
    // Put it back: the reboot checks below expect this hero's own name.
    ev("(function(){var p=window.prompt;window.prompt=function(){return 'Storm'};try{renameSave(" + JSON.stringify(id) + ");}finally{window.prompt=p;}})()");
    return listed === 'Renamed In Test' || 'the list still says ' + listed;
  });
  check('[universes] the manager speaks this pack\'s words', () => {
    ev('openUniverseManager()');
    const t = ev("document.getElementById('universe-modal-body').textContent");
    ev('closeUniverseModal()');
    if (/NPCs & villains|No tone or power level/.test(t)) return t.replace(/\s+/g, ' ').slice(0, 160);
    return /Narrator Character/.test(t) || 'never uses this pack\'s word: ' + t.replace(/\s+/g, ' ').slice(0, 160);
  });
  check('[conflict] an ended fight cannot be advanced', () => {
    ev('startConflict();endConflict();');
    const before = ev('JSON.stringify({r:S.conflict.round,log:S.conflict.log.length})');
    ev('nextTurn();nextRound();');
    return ev('JSON.stringify({r:S.conflict.round,log:S.conflict.log.length})') === before
      || 'an inactive conflict advanced';
  });
  check('[storage] a universes key of the wrong shape does not take the app down', () => {
    const good = ev("localStorage.getItem('rpg:marvel-multiverse:universes')");
    const bad = ['{"version":2,"universes":"nope"}', '{"version":2,"universes":[null,{"id":"u_x"}]}', '42', '"a string"'];
    for (const b of bad) {
      const r = ev('(function(){try{localStorage.setItem("rpg:marvel-multiverse:universes",' + JSON.stringify(b) + ');'
        + 'U=null;var u=loadUniverses();migrateUniverseSeries();'
        + 'return Array.isArray(u.universes)?"ok":"universes is "+typeof u.universes;}catch(e){return "THREW: "+e.message;}})()');
      if (r !== 'ok') return b + ' -> ' + r;
    }
    ev('localStorage.setItem("rpg:marvel-multiverse:universes",' + JSON.stringify(good) + ');U=null;loadUniverses();');
    return true;
  });
  check('[storage] the shared world is re-read when another tab writes it', () => {
    // The whole blob was cached for the life of the page, so this tab's next
    // save() wrote its stale copy back and deleted the other tab's work.
    return ev("typeof window.addEventListener==='function'")
      && ev('(function(){var hit=false;var k="rpg:marvel-multiverse:universes";'
        + 'var before=U;window.dispatchEvent(new window.StorageEvent("storage",{key:k}));'
        + 'return U!==before||U!==null;})()') !== false;
  });

  const blankAgain = await reboot(freshTable);
  check('coming back to a fresh table opens on the characters, with nothing on top', () =>
    (blankAgain.page === 'page-npcs' && !blankAgain.open.length) || JSON.stringify(blankAgain));
  const playedAgain = await reboot(storageNow());
  check('coming back to a hero in play opens on their sheet', () =>
    (playedAgain.page === 'page-hero' && !playedAgain.open.length && playedAgain.name === 'Storm') || JSON.stringify(playedAgain));

  // To the file, not the folder: opened from disk, a folder link shows Chrome's file
  // listing instead of the game.
  check('the launcher links to it', () =>
    /href="marvel\/index\.html"/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')));

  // The rulebook sits beside the pack for reference, in a public repo. A broadened
  // ignore rule or a rename must not be what publishes it.
  check('the rulebook and its OCR stay out of the repo', () => {
    const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
    return (/marvel-multiverse\/Marvel-Multiverse-RPG-Core-Rulebook\.\*/.test(ignore)
      && /marvel-multiverse\/\.book\*\//.test(ignore)) || 'ignore rules are gone';   // .book (text PDF) and .book-scan
  });

  // ─── the sheet reads the character, instead of naming them ──────────────────
  // The pack shipped the same thing the official sheets give you: power names, and
  // then go and find the book. powers.js and traits.js carry what each one DOES; these checks are
  // that the text is there, that it is the book's, and that a name with the
  // character's own particulars stuck to it still finds it.
  check('[rules] the catalogue is the whole of both lists', () => {
    const n = ev('[Object.keys(MMR_POWER_RULES).length,Object.keys(MMR_TRAIT_RULES).length,Object.keys(MMR_TAG_RULES).length].join()');
    // Core 385/57/48. Spider-Verse adds 2 narrative powers, 6 traits and 4 tags. X-Men adds
    // 5 narrative powers; of its 6 traits 4 are Spider-Verse's again, and of its 8 tags 2
    // are Spider-Verse's and Krakoan replaces the core's, so 2 new traits and 5 new tags.
    // Avengers prints Iconic Item and Power Slider; of its 2 traits both are reprints, and of
    // its 8 tags 4 are new (Allspeak, Media Awareness, Signature Item, Worthy). Secret Wars
    // adds 14 narrative powers (its 15 less Reality Manipulation, the Avengers book's), 3
    // traits (From Range, Hard to Kill, The Hunger) and 1 tag (Ageless).
    return n === '408,68,62' || 'powers,traits,tags = ' + n;
  });
  check('[rules] the X-Men book adds its own narrative powers, verifies Bullpen ones and updates Krakoan', () => {
    const r = ev(`(function(){var P=MMR_POWER_RULES,T=MMR_TAG_RULES;return [
      P['Duplicate Self']&&P['Duplicate Self'].set+'/'+P['Duplicate Self'].book,
      Object.keys(P).filter(function(n){return P[n].book==='xmen'&&P[n].set!=='Narrative';}).length,
      T['Krakoan']&&[T['Krakoan'].book,T['Krakoan'].updates,T['Krakoan'].updatesPage>0].join('/'),
      MMR_TRAIT_RULES['Hive Mind']&&MMR_TRAIT_RULES['Hive Mind'].book].join('|');})()`);
    // The X-Men book came first (Spider-Verse cites its pages and reprints its powers "for
    // your convenience"), so it prints 43 powers first. Spider-Verse rewords Copy Psyche and
    // Resurrect, the Avengers book Power Slider and Secret Wars Precognition 1, which leaves
    // 39 rows in X-Men's words. Spider-Verse also rewords Hive Mind (no longer Brood only).
    return r === 'Narrative/xmen|39|xmen/core/true|spiderverse' || r;
  });
  // The owner's call, 2026-12-03: a book's own words beat the Bullpen's paraphrase.
  check('[rules] a power any book prints is in that book\'s words, not the Bullpen\'s', () => {
    const r = ev(`(function(){var P=MMR_POWER_RULES;return [
      /15 Focus per round/.test(P['Time-Out'].cost||'')+'',
      /Techno-Organic virus/.test(P['Cure-All'].effect)+'/'+P['Cure-All'].book,   // Spider-Verse reprints it word for word
      /Prerequisites:/.test(P['Blink'].effect)+'',
      Object.keys(P).filter(function(n){return P[n].source;}).length].join('|');})()`);
    // Time-Out's cost per round is the rule the Bullpen dropped; the Bullpen's effects end in
    // "Prerequisites: ..." where the books print it as a field of its own; 13 powers are in
    // no book on disk and stay the Bullpen's (Iconic Item was the fourteenth, until the Avengers
    // book; Secret Wars prints five more: the four emotion powers and Power Cosmic).
    return r === 'true|true/xmen|false|8' || r;
  });
  check('[rules] a rule a later book rewords keeps the earlier wording for that book\'s own characters', () => {
    const rulesOn = id => {
      const p = ev('mmrProfile(' + JSON.stringify(id) + ')');
      return ev('mmrInBook(' + JSON.stringify(p.book || 'core') + ', function(){return [mmrTraitRule("Infector").rule.effect, mmrTraitRule("Hive Mind").rule.effect];})');
    };
    const shathra = rulesOn('shathra'), brood = rulesOn('brood'), core = ev('[mmrTraitRule("Infector").rule.book]');
    const ok = /Carrion Virus/.test(shathra[0]) && !/Brood only/.test(shathra[1])
      && /Brood implantation/.test(brood[0]) && /Brood only/.test(brood[1]) && core[0] === 'secretwars';
    return ok || JSON.stringify({ shathra: shathra.map(s => s.slice(0, 80)), brood: brood.map(s => s.slice(0, 80)), core });
  });
  // ─── the Avengers Expansion: iconic items and battle suits ──────────────────
  // Printed in boxes beside the powers; tools/pdftext.py finds the box by its fill, so its
  // lines stay out of the power columns ("Stackable" is not a power of Bucky's).
  check('[avengers] items are read out of their boxes, not into the powers', () => {
    const p = byName('Captain America (Bucky Barnes)'), wl = byName('Whiplash'), kj = byName('Kid Juggernaut');
    const it = p.items && p.items[0];
    const got = [
      it && it.kind, it && it.name, it && it.powers.join(' | '), it && it.restrictions.join(' | '), it && it.value,
      p.powers.some(x => /Stackable|Weapon:|Power Value/.test(x.name)),
      wl.items.map(i => i.kind + ':' + i.name).join(' + '),
      kj.items[0].tags.join(),
    ].join(' || ');
    const want = "Iconic Item || Captain America's Shield || Reduced Focus | Shield 1 | Stackable | Weapon: Range: Reach/10, Melee/Agility Damage Multiplier bonus: +1."
      + " || Carried | Flashy | Requires: Shield 1 power || 1 || false || Battle Suit:Whiplash's Armor + Iconic Item:Whiplash's Energy Whips || Alternate Form";
    return got === want || got;
  });
  check('[avengers] every item is on its profile, with a value, and 32 of them', () => {
    const items = profiles.filter(p => p.book === 'avengers').flatMap(p => (p.items || []).map(i => ({ p: p.name, ...i })));
    const bad = items.filter(i => !i.name || !i.powers.length || !i.value || !/^(Iconic Item|Battle Suit)$/.test(i.kind));
    // No book before it has an item box (Secret Wars, after it, does).
    const elsewhere = profiles.filter(p => ['core', 'spiderverse', 'xmen'].includes(p.book || 'core') && p.items).length;
    return (items.length === 32 && !bad.length && !elsewhere) || items.length + ' items; bad: ' + bad.map(i => i.p).join(', ') + '; elsewhere ' + elsewhere;
  });
  check('[avengers] known answers from the pages', () => {
    const av = n => profiles.filter(p => p.name === n && p.book === 'avengers')[0];
    const got = [
      av('J2') && av('J2').traits.filter(t => /^Big/.test(t))[0],
      av('Quake') && av('Quake').teams + ' / ' + av('Quake').base,
      av('Odin') && av('Odin').teams,
      av('Shroud') && av('Shroud').powers.length + ' ' + /Darkforce/.test(av('Shroud').formNote),
      av('Absorbing Man') && av('Absorbing Man').powers.filter(x => x.name === 'Copy Power')[0].set,
      av('All-Father Thor').items[0].powers.filter(n => /^Weapon/.test(n))[0],
    ].join(' || ');
    const want = 'Big (Reach 2; J2 form only) || Avengers, S.H.I.E.L.D. / Mobile || Avengers (1,000,000 B.C.) || 15 true'
      + ' || Power Control (Limited To Touched Objects) || Weapon: Range: Reach/Unlimited, Melee/Agility Damage Multiplier bonus: +1.';
    return got === want || got;
  });
  check('[avengers] an item\'s own powers and Obvious restrictions have rules', () => {
    const r = ev(`(function(){var I=MMR_ITEM_RULES;return [Object.keys(I).length,
      I['Stackable']&&I['Stackable'].kind+'/'+I['Stackable'].book+'/'+I['Stackable'].page,
      I['Flashy']&&I['Flashy'].kind, mmrItemPowerRule('Weapon: Range: Reach/10').name, mmrItemPowerRule('Shield 1').rule.set,
      MMR_POWER_RULES['Iconic Item'].book, MMR_POWER_RULES['Power Slider'].book+'/'+MMR_POWER_RULES['Power Slider'].updates].join('|');})()`);
    // 35 from the Avengers book; Secret Wars adds 4 item powers, Paired Item and 12 narrative
    // items, rewords Iconic Item, and adds a criterion to Power Slider.
    return r === '52|power/avengers/107|restriction|Weapon|Shield Bearer|secretwars|secretwars/avengers' || r;
  });
  check('[avengers] the stat block, the Narrator\'s copy and the printed page all show the items', () => {
    const html = ev("mmrStatBlockHTML(mmrProfile('captain-america-bucky-barnes'),{wide:true})");
    const row = ev("mmrRosterRow(mmrProfile('captain-america-bucky-barnes'))");
    const npc = ev("mmrNpcRulesHTML(mmrRosterRow(mmrProfile('captain-america-bucky-barnes')))");
    const sheet = ev("(function(){var c=mmrCharFromProfile(mmrProfile('iron-man-hulkbuster-armor'));return [c.sheet.items.length, mmrSheetPrintHTML(c)];})()");
    const ok = /Captain America&#39;s Shield|Captain America's Shield/.test(html) && /can stack \+1 on top of the same/.test(html)
      && /^Captain America's Shield \(Iconic Item, Power Value 1\): Reduced Focus, Shield 1, Stackable/.test(row.items || '')
      && /can stack \+1/.test(npc) && sheet[0] === 1 && /Hulkbuster Armor · Battle Suit · Power Value 20/.test(sheet[1])
      && !('items' in ev("mmrRosterRow(mmrProfile('spider-man-peter-parker'))"));
    return ok || JSON.stringify({ html: /Stackable/.test(html), row: row.items, npc: /Stackable/.test(npc), sheet: sheet[0] });
  });
  // ─── the Secret Wars Expansion: Rank X ──────────────────────────────────────
  // Fourteen beings too powerful for numbers: a page with no stat block, read for its
  // biography, STANDARD BEHAVIOR and narrative powers, limitations and items.
  check('[secret wars] the Rank X profiles are read whole, with no numbers', () => {
    const x = profiles.filter(p => p.rankX);
    const g = x.filter(p => p.name === 'Galactus')[0];
    const got = [
      x.length, x.every(p => p.book === 'secretwars' && p.rank === 'X'),
      g && g.otherNames, g && g.associates,
      g && g.powers.length + '/' + g.powers.every(q => q.set === 'Narrative'),
      g && g.limitations.join(), g && g.narrativeItems.join(),
      g && /^Upon arriving at a planet, Galactus summons his Elemental Converter/.test(g.behavior),
      x.filter(p => p.name === 'Captain Universe')[0].limitations[1],
    ].join(' || ');
    const want = "14 || true || Galan, Devourer of Worlds || Silver Surfer || 12/true || Cosmic Hunger"
      + " || Elemental Converter,Galactus' Armor,Taa II,Ultimate Nullifier || true"
      + " || Limited Omnipotence (can use any powers from the Basic, Elemental Control and Healing sets, plus any power sets that its host already uses)";
    return got === want || got;
  });
  check('[secret wars] a Rank X card shows its rules and cannot be played', () => {
    const html = ev("mmrStatBlockHTML(mmrProfile('galactus'),{wide:true})");
    const ok = /Rank X/.test(html) && /Standard behavior/.test(html) && /life force of an\s+entire planet/.test(html)
      && /Narrative powers/.test(html) && /herald/i.test(html) && /pistol-sized weapon/.test(html)
      && !/>Abilities<|>Vitals<|is-band|is-vband/.test(html);    // no stat-block cards (the rules may say "Health")
    if (!ok) return 'stat block: ' + html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 300);
    const saves = ev('Object.keys(localStorage).length'), cur = ev('JSON.stringify(S.char)');
    ev("mmrPlayProfile('galactus')");
    if (ev('Object.keys(localStorage).length') !== saves || ev('JSON.stringify(S.char)') !== cur) return 'Rank X became a hero';
    // The search box still holds an earlier check's "spider-man"; clear it, then put it back.
    const q = ev('_mmrOfficialQuery');
    ev("showTab('npcs');_mmrOfficialQuery='';mmrBookOfficial('secretwars');_mmrOfficialOpen['galactus']=true;mmrRepaintOfficial()");
    const card = [...list().querySelectorAll('.npc-card.open')].map(c => c.textContent).join('');
    ev("_mmrOfficialOpen['galactus']=false;mmrBookOfficial('');_mmrOfficialQuery=" + JSON.stringify(q) + ';mmrRepaintOfficial()');
    return (/Add to table/.test(card) && !/Play as/.test(card) && /Secret Wars p\.\s221/.test(card)) || 'card: ' + card.slice(0, 200);
  });
  check('[secret wars] a table\'s copy of a Rank X being syncs safely and keeps its rules', () => {
    const row = ev("mmrRosterRow(mmrProfile('galactus'))");
    const bad = Object.keys(row).filter(k => row[k] === undefined || row[k] === null || (typeof row[k] === 'number' && isNaN(row[k])));
    const npc = ev("mmrNpcRulesHTML(mmrRosterRow(mmrProfile('galactus')))");
    const ok = !bad.length && row.rank === 'X' && row.limitations === 'Cosmic Hunger' && /Ultimate Nullifier/.test(row.narrativeItems)
      && /^Narrative: Create Herald/.test(row.powers) && /life force of an\s+entire planet/.test(npc) && /pistol-sized weapon/.test(npc)
      && !('health' in row) && !('narrativeItems' in ev("mmrRosterRow(mmrProfile('spider-man-peter-parker'))"));
    return ok || JSON.stringify({ bad, rank: row.rank, lim: row.limitations, items: row.narrativeItems, powers: (row.powers || '').slice(0, 40) });
  });
  check('[secret wars] known answers from the pages', () => {
    const sw = n => profiles.filter(p => p.name === n && p.book === 'secretwars')[0];
    const got = [
      sw('Abyss').abilities.logic.score,                    // LOGIC prints inside its own score box
      sw('Volcana').healthDR + ' ' + /—\/-1/.test(sw('Volcana').formNote),
      sw('Zombie').damage.ego.ability + '/' + sw('Zombie').damage.logic.ability + '/' + sw('Zombie').powers.length,
      sw('Psycho-Man').damage.ego.ability,
      sw('Builder').powers.filter(q => q.set === 'Narrative').map(q => q.name).join(),
      sw('Terrax').damage.agility.mult,
      /^Abyss is sly, cunning and tactical/.test(sw('Abyss').personality),   // "Playing As"
      sw('Spider-Woman').page,
    ].join(' || ');
    return got === '5 || 0 true || -1/-1/0 || 3 || DNA Manipulation || 8 || true || 240' || got;
  });
  check('[secret wars] its items, a note and a tag under the box included', () => {
    const items = profiles.filter(p => p.book === 'secretwars').flatMap(p => (p.items || []).map(i => ({ p: p.name, ...i })));
    const mv = items.filter(i => i.name === 'Nega-Bands')[0], nova = items.filter(i => /^Nova Helmet/.test(i.name))[0];
    const got = [
      items.length, items.every(i => i.name && i.powers.length && i.value),
      mv && mv.note, mv && mv.powers.some(n => /Note/.test(n)), mv && mv.restrictions.join(),
      nova && (nova.tags || []).join(), nova && nova.powers.some(n => /Wearer/.test(n)),
      profiles.filter(p => p.name === 'Wizard' && p.book === 'secretwars')[0].items.map(i => i.kind).join('+'),
    ].join(' || ');
    const want = '14 || true || Mar-Vell has Mighty 2, so for him, the Power Value is 20. || false || Flashy,Paired Item,Worn'
      + ' || A.I. (Xandarian Worldmind) || false || Battle Suit+Iconic Item+Iconic Item';
    if (got !== want) return got;
    const html = ev("mmrStatBlockHTML(mmrProfile('captain-mar-vell'),{wide:true})");
    return (/for him, the Power Value is 20/.test(html) && /swap places with the other person/.test(html)
      && /single part of the item/.test(html)) || 'Nega-Bands box lacks its note or rules';
  });
  check('[secret wars] its rules: narrative limitations and items, and Power Slider keeps its six', () => {
    const r = ev(`(function(){var P=MMR_POWER_RULES,I=MMR_ITEM_RULES,L=MMR_LIMITATION_RULES;return [
      Object.keys(L).length, L['Cosmic Hunger'].book+'/'+L['Cosmic Hunger'].page,
      I['Cosmic Cube'].kind, I['Infinity Gauntlet']&&I['Infinity Gauntlet'].kind, I['Paired Item'].kind, I['Entangled'].kind,
      /Blood Curse:/.test(P['Power Slider'].effect)&&/Energy Supply:/.test(P['Power Slider'].effect),
      mmrInBook('avengers',function(){return /Energy Supply/.test(mmrPowerRule('Power Slider').rule.effect);}),
      /Lycanthropy/.test(MMR_TRAIT_RULES['Infector'].effect)].join('|');})()`);
    return r === '8|secretwars/201|narrative|narrative|restriction|power|true|false|true' || r;
  });
  check('[secret wars] no lost ligature or shifted heading survives', () => {
    const t = JSON.stringify(profiles.filter(p => p.book === 'secretwars'))
      + ev('JSON.stringify([MMR_POWER_RULES,MMR_ITEM_RULES,MMR_LIMITATION_RULES,MMR_TRAIT_RULES,MMR_TAG_RULES])');
    const m = /\b[aAoO] (?:er|en)\b|\ble \.|[\u0000-\u0008\u000b\u000e-\u001f\u0080-\u009fƂ]|\bft\b/.exec(t);
    return !m || JSON.stringify(t.slice(Math.max(0, m.index - 30), m.index + 20));
  });
  check('[rules] the sheet of a Spider-Verse character shows its own book\'s Infector', () => {

    const html = ev("mmrStatBlockHTML(mmrProfile('shathra'),{wide:true})");
    return (/Carrion Virus/.test(html) && !/Brood implantation/.test(html)) || 'wrong Infector on Shathra';
  });
  check('[rules] known answers, word for word off the page', () => {
    const want = [
      ["MMR_POWER_RULES['Clobber'].effect",
        'The character makes a close attack against an enemy. If the attack is a success, the enemy takes regular damage. On a Fantastic success, the enemy takes double damage and is knocked prone.'],
      ["MMR_POWER_RULES['Spider-Sense'].set", 'Spider-Powers'],
      ["MMR_POWER_RULES['Spider-Sense'].page", 120],
      ["MMR_POWER_RULES['Mighty 4'].rank", 4],
      ["MMR_POWER_RULES['Webslinging'].prereqs.join()", 'Webcasting'],
      ["MMR_TRAIT_RULES['Combat Reflexes'].effect",
        'The character can react quickly in combat. This grants them one additional reaction each round.'],
      ["MMR_TAG_RULES['X-Gene'].effect",
        'The character has mutant genes that cause them to develop super-powers.\n\nRestriction: For mutants only.'],
    ];
    const bad = want.filter(([e, v]) => ev(e) !== v).map(([e, v]) => e + ' -> ' + JSON.stringify(ev(e)));
    return !bad.length || bad.join(' | ');
  });
  check('[rules] the text is prose, not OCR', () => {
    // Each of these was in the generated file and was read off the page to fix it: a
    // lost space after a digit ("reach to 2.They"), a hyphen standing in for an em dash
    // ("their ancestors-is"), a doubled full stop. The pattern is tested HERE rather
    // than inside an evaluated string, where a backslash belongs to the string first.
    const cats = JSON.parse(ev('JSON.stringify([MMR_POWER_RULES,MMR_TRAIT_RULES,MMR_TAG_RULES,MMR_ITEM_RULES])'));
    const ocr = /[a-z0-9]\.[A-Z][a-z]|\.\. |[a-z]{3,}- [a-z]|[a-z]{3,}-(?:is|are|was|were)\b/;
    const bad = [];
    cats.forEach(c => Object.keys(c).forEach(k => {
      const m = ocr.exec(c[k].effect || '');
      if (m) bad.push(k + ': ' + JSON.stringify(m[0]));
    }));
    return !bad.length || bad.slice(0, 5).join(' | ');
  });
  check('[rules] every name on every profile finds its rule', () => {
    const miss = ev(`(function(){
      const out={powers:[],traits:[],tags:[]};
      MMR_PROFILES.forEach(function(p){
        (p.powers||[]).forEach(function(x){if(!mmrPowerRule(x.name).rule)out.powers.push(x.name);});
        (p.traits||[]).forEach(function(t){if(!mmrTraitRule(t).rule)out.traits.push(t);});
        (p.tags||[]).forEach(function(t){if(!mmrTagRule(t).rule)out.tags.push(t);});});
      return JSON.stringify({p:out.powers.slice(0,4),t:out.traits.slice(0,4),
        g:Array.from(new Set(out.tags))});})()`);
    const m = JSON.parse(miss);
    if (m.p.length || m.t.length) return 'unresolved: ' + miss;
    // The scan's Doctor Strange printed a Prescription Pad tag the book never defined; the
    // corrected printing dropped it, so now every tag resolves too.
    return !m.g.length || 'unresolved tags: ' + miss;
  });
  check('[rules] a name with the character\'s own particulars on it still resolves', () => {
    const cases = [
      ['mmrPowerRule("Animal Communication (Squirrels)")', 'Animal Communication', 'Squirrels'],
      ['mmrTraitRule("Connections: Military (Dora Milaje)")', 'Connections', 'Military (Dora Milaje)'],
      ['mmrTraitRule("Surprising Power (2) (Grand Illusion, Mirror Images)")', 'Surprising Power', '2; Grand Illusion, Mirror Images'],
      ['mmrTagRule("Enemy: Red Skull")', 'Enemy', 'Red Skull'],
    ];
    const bad = cases.filter(([e, n, note]) =>
      ev(e + '.name') !== n || ev(e + '.note') !== note || !ev('!!' + e + '.rule'))
      .map(([e]) => e + ' -> ' + ev('JSON.stringify({name:' + e + '.name,note:' + e + '.note,rule:!!' + e + '.rule})'));
    return !bad.length || bad.join(' | ');
  });
  check('[rules] the OCR\'s spelling of a power set is not what the sheet prints', () => {
    const bad = [['Martialarts', 'Martial Arts'], ['Super-Strengths', 'Super-Strength'],
      ['Omniversal Travels', 'Omniversal Travel'], ['Magic (Sorcery Set)', 'Magic (Sorcery)'],
      ['Elemental Control (Fire)', 'Elemental Control (Fire)']]
      .filter(([a, b]) => ev('mmrSetLabel(' + JSON.stringify(a) + ')') !== b)
      .map(([a, b]) => a + ' -> ' + ev('mmrSetLabel(' + JSON.stringify(a) + ')') + ', wanted ' + b);
    return !bad.length || bad.join(' | ');
  });
  check('[sheet] a power on the sheet carries its rule, its cost and what it needs', () => {
    ev("showTab('hero')");
    const t = doc.getElementById('hero-sheet').textContent;
    if (!/Elemental Barrage/.test(t)) return 'Storm\'s powers are not on the sheet';
    const rule = ev("MMR_POWER_RULES['Elemental Barrage'].effect").slice(0, 40);
    if (t.indexOf(rule) < 0) return 'the rule text is missing: ' + JSON.stringify(rule);
    // The chips are the part you read mid-turn.
    return /15 FOCUS|15 Focus/i.test(t) || 'no Focus cost on the card';
  });
  check('[sheet] traits and tags carry their text too', () => {
    const t = doc.getElementById('hero-sheet').textContent;
    const trait = ev("MMR_TRAIT_RULES['Combat Reflexes'].effect").slice(0, 40);
    const tag = ev("MMR_TAG_RULES['Krakoan'].effect").slice(0, 40);
    if (t.indexOf(trait) < 0) return 'no trait text';
    return t.indexOf(tag) >= 0 || 'no tag text';
  });
  check('[sheet] one rules switch, and it is this pack\'s own setting', () => {
    const onSheet = doc.querySelectorAll('#hero-sheet .mmr-rules-btn').length;
    if (onSheet !== 1) return onSheet + ' switches on the sheet';
    ev('mmrToggleRules()');
    const off = ev("document.documentElement.classList.contains('mmr-no-rules')");
    const key = ev("localStorage.getItem('rpg:marvel-multiverse:mmr_rules')");
    ev('mmrToggleRules()');
    if (!off) return 'the switch does not fold the text away';
    if (key !== 'off') return 'stored as ' + key;
    return !ev("localStorage.getItem('mmr_rules')") || 'it wrote an un-namespaced key as well';
  });
  check('[cast] a copy on the table reads, instead of listing labels', () => {
    // A roster row is flat text because that is what syncs, so before this it was the
    // same problem one tab over: names, and then go and find the book.
    const row = ev("S.npcs.filter(n=>!n.fromHero)[0]");
    if (!row) return 'no copy on the table to read';
    const h = ev('mmrNpcRulesHTML(S.npcs.filter(n=>!n.fromHero)[0])');
    const spider = ev("MMR_POWER_RULES['Spider-Sense'].effect").slice(0, 40);
    if (h.indexOf(spider) < 0) return 'the power rules never reach the row: ' + h.slice(0, 120);
    const trait = ev("MMR_TRAIT_RULES['Combat Reflexes'].effect").slice(0, 40);
    return h.indexOf(trait) >= 0 || 'the trait rules never reach the row';
  });
  check('[cast] the rules follow the row\'s OWN names once a Narrator edits it', () => {
    // The copy is theirs to change. Looking the rules up from the profile it came from
    // would show the book's powers under a list they had rewritten.
    const h = ev("mmrNpcRulesHTML({profile:'spider-man-peter-parker',"
      + "powers:'Super-Strength: Clobber',traits:'Berserker',tags:''})");
    const clobber = ev("MMR_POWER_RULES['Clobber'].effect").slice(0, 40);
    if (h.indexOf(clobber) < 0) return 'the edited list was ignored';
    const spider = ev("MMR_POWER_RULES['Spider-Sense'].effect").slice(0, 40);
    return h.indexOf(spider) < 0 || 'it showed the book\'s powers instead of theirs';
  });
  check('[cast] a name the book never prints shows no rule rather than a wrong one', () => {
    const h = ev("mmrNpcRulesHTML({powers:'Basic: Not A Real Power',traits:'',tags:''})");
    return (h.indexOf('Not A Real Power') >= 0 && /No rules text/.test(h))
      || 'a made-up power got a rule: ' + h.slice(0, 160);
  });
  check('[cast] the body hook is optional, so the other games are untouched', () =>
    ev("(function(){var f=SYS.npc.bodyExtra;SYS.npc.bodyExtra=undefined;"
      + "try{return npcPackBody(S.npcs.filter(function(n){return !n.fromHero})[0]).indexOf('mmr-npc-rules')<0;}"
      + "finally{SYS.npc.bodyExtra=f;}})()") === true);

  check('[print] the sheet prints as blocks with the rules in them', () => {
    const h = ev('(function(){try{return prBlockSheetHTML(S.char,{});}catch(e){return "THREW: "+e.message;}})()');
    if (/^THREW/.test(h)) return h;
    const rule = ev("MMR_POWER_RULES['Elemental Barrage'].effect").slice(0, 40);
    // It used to be SYS.sheetExtra with its tags stripped: one run-on paragraph of
    // every word on the sheet, which for a character out of the book is 2,000 of them.
    if ((h.match(/pr-blk-t/g) || []).length < 4) return 'not blocks: ' + (h.match(/pr-blk-t/g) || []).length;
    if (h.indexOf(rule.replace(/&/g, '&amp;')) < 0) return 'the rules text never reaches paper';
    return !/\[object/.test(h) || 'printed [object Object]';
  });
  check('[print] a pack with no printed prose of its own still gets the old behaviour', () =>
    ev('typeof SYS.sheetPrint') === 'function'
      && ev("(function(){var f=SYS.sheetPrint;SYS.sheetPrint=undefined;"
        + "try{return /pr-id/.test(prBlockSheetHTML(S.char,{}));}finally{SYS.sheetPrint=f;}})()") === true);

  // ─── §5A: the pre-generated ones are not altered, and yours is yours ────────
  // "The pre-generated characters should not be altered. However, once a hero is yours,
  // they can be editable. Tony Stark wears more than one armor, for instance!"
  //
  // Every check below is about one of two things: that the catalogue cannot move, and
  // that the sheet reads mmrEffective() rather than the data under it. A reader that
  // reaches past mmrEffective() shows the base value while an armor is on, and that is
  // the whole bug class this milestone can introduce.
  check('[own] the book is frozen, and a write to it does not stick', () => {
    const r = ev("(function(){var p=mmrProfile('sunspot');var was=[p.health,p.traits.length];"
      + "try{p.health=1;}catch(e){}try{p.traits.push('Made Up');}catch(e){}"
      + "try{p.abilities.melee.score=99;}catch(e){}"
      + "return [p.health===was[0],p.traits.length===was[1],p.abilities.melee.score!==99,"
      + "Object.isFrozen(MMR_PROFILES)];})()");
    return r.every(Boolean) || 'health/traits/abilities/frozen = ' + JSON.stringify(r);
  });

  playFromOfficial('Sunspot');
  check('[own] playing one copies it: the sheet is the save\'s own data', () => {
    const r = ev("(function(){var c=S.char;var p=mmrProfile('sunspot');"
      + "return [!!c.sheet,c.sheet!==p,c.sheet.health===p.health,c.sheet.abilities!==p.abilities,"
      + "!!c.profileFields,c.activeLoadout==='base',c.profile==='sunspot'];})()");
    return r.every(Boolean) || JSON.stringify(r);
  });
  check('[own] an edit reaches the save and never the book', () => {
    ev("mmrOwnSet('health',123);mmrOwnSet('realName','ZZBASE');mmrOwnAbilitySet('melee','score',4);"
      + "mmrOwnDamageSet('melee','mult',9);mmrOwnSpeedsSet('Run 7, Fly 20');mmrOwnSet('history','ZZHIST')");
    const r = ev("(function(){var c=S.char,p=mmrProfile('sunspot');return ["
      + "c.sheet.health===123,c.sheet.realName==='ZZBASE',c.sheet.abilities.melee.score===4,"
      + "c.sheet.damage.melee.mult===9,c.sheet.speeds.fly===20,c.sheet.history==='ZZHIST',"
      + "p.health===90,p.realName==='Roberto \"Bobby\" Da Costa',p.abilities.melee.score===3,"
      + "c.blocks.abilities.melee===4];})()");
    return r.every(Boolean) || JSON.stringify(r);
  });
  check('[own] Defense and Check are trained, so changing a score does not move them', () => {
    // §2: they cannot be derived. The legality report is what mentions the disagreement.
    const r = ev("(function(){var a=S.char.sheet.abilities.melee,p=mmrProfile('sunspot');"
      + "return [a.score===4,a.def===p.abilities.melee.def,a.check===p.abilities.melee.check];})()");
    return r.every(Boolean) || JSON.stringify(r);
  });

  const bootWith = async stored => {
    const w = new JSDOM(loadAppHTML(ENTRY), {
      runScripts: 'dangerously', pretendToBeVisual: true,
      url: 'http://localhost/' + ENTRY, virtualConsole: new VirtualConsole(),
      beforeParse(win) { Object.keys(stored).forEach(k => win.localStorage.setItem(k, stored[k])); },
    });
    await waitReady(w.window);
    return w.window;
  };
  const back = await bootWith(storageNow());
  check('[own] every field class comes back after a reload', () => {
    const r = back.eval("(function(){var c=S.char;return [c.sheet.health===123,c.sheet.realName==='ZZBASE',"
      + "c.sheet.abilities.melee.score===4,c.sheet.damage.melee.mult===9,c.sheet.speeds.fly===20,"
      + "c.sheet.history==='ZZHIST'];})()");
    return r.every(Boolean) || JSON.stringify(r);
  });
  check('[own] and the book is still the book in a fresh window', () =>
    (back.eval("mmrProfile('sunspot').health") === 90
      && back.eval("mmrProfile('sunspot').realName") === 'Roberto "Bobby" Da Costa')
    || 'the saved edits came back as the catalogue');

  // ─── the armor ─────────────────────────────────────────────────────────────
  check('[own] an armor is an overlay: it changes the sheet and not the base', () => {
    ev("mmrLoadoutNew('Hulkbuster');mmrOwnSet('health',100);mmrOwnSet('realName','ZZSUIT');"
      + "mmrOwnAdd('traits','Immovable');mmrOwnRemove('powers','Discipline 1')");
    const r = ev("(function(){var c=S.char,e=mmrEffective(c);return ["
      + "e.health===100,c.sheet.health===123,"
      + "e.realName==='ZZSUIT',c.sheet.realName==='ZZBASE',"
      + "e.traits.indexOf('Immovable')>=0,c.sheet.traits.indexOf('Immovable')<0,"
      + "!e.powers.some(function(x){return x.name==='Discipline 1'}),"
      + "c.sheet.powers.some(function(x){return x.name==='Discipline 1'})];})()");
    return r.every(Boolean) || JSON.stringify(r);
  });
  // Read the CARDS, not the whole tab: the Loadouts card is supposed to print both
  // values — "Real name ZZBASE → ZZSUIT" is the delta, and it is the screen the overlay
  // exists for. The cards are where a reader that went to ch.sheet instead of
  // mmrEffective() would show itself. Strings rather than numbers, because any number
  // is somewhere else on the page anyway.
  const bgText = () => { ev("showTab('hero')"); const el = doc.querySelector('#hero-sheet .is-bg'); return el ? el.textContent : 'NO BACKGROUND CARD'; };
  const powText = () => { const el = doc.querySelector('#hero-sheet .is-powers'); return el ? el.textContent : 'NO POWERS CARD'; };
  check('[own] the drawn sheet shows the armor, not the value underneath it', () => {
    const bg = bgText();
    if (bg.indexOf('ZZSUIT') < 0) return 'the armor is not on the sheet: ' + bg.slice(0, 120);
    if (bg.indexOf('ZZBASE') >= 0) return 'the base value is on the sheet while the armor is on';
    return powText().indexOf('Discipline 1') < 0 || 'a power the armor removes is still drawn';
  });
  check('[own] taking it off puts the base sheet back', () => {
    ev("mmrLoadoutActivate('base')");
    const bg = bgText();
    return (bg.indexOf('ZZBASE') >= 0 && bg.indexOf('ZZSUIT') < 0 && powText().indexOf('Discipline 1') >= 0)
      || 'the base sheet did not come back: ' + bg.slice(0, 120);
  });
  check('[own] the delta names exactly what the armor changes', () => {
    const d = ev("JSON.stringify(mmrLoadoutDelta(S.char,S.char.loadouts[0]))");
    const list_ = JSON.parse(d);
    const has = (how, text) => list_.some(x => x.how === how && String(x.text) === text);
    const set = f => list_.filter(x => x.how === 'set' && x.what === f)[0];
    if (!has('add', 'Immovable')) return 'the added trait is missing: ' + d;
    if (!has('remove', 'Discipline 1')) return 'the removed power is missing: ' + d;
    const hp = set('Health');
    if (!hp || hp.from !== 123 || hp.to !== 100) return 'Health reads ' + JSON.stringify(hp);
    // Nothing it does NOT change may appear: that is what makes this screen readable.
    return !list_.some(x => x.what === 'Karma') || 'it claims to change Karma';
  });
  check('[own] 40 of 75 into a suit that prints 100 is 65 of 100', () => {
    const pure = ev("[mmrCarryPool(40,75,100),mmrCarryPool(40,100,75),mmrCarryPool(75,75,100),mmrCarryPool(100,100,75)]");
    if (String(pure) !== '65,15,100,75') return 'pure: ' + pure;
    // And wired, at the exact numbers: a base that prints 75, a suit that prints 100,
    // standing at 40. Focus, which the suit does not change, does not move; nor does
    // Karma, which is a resource and not a capacity.
    const r = ev("(function(){var c=S.char;mmrOwnSet('health',75);"
      + "c.blocks.pools={health:40,focus:10};var k=c.sheet.karma;"
      + "mmrLoadoutActivate(c.loadouts[0].id);"
      + "return [c.blocks.pools.health,c.blocks.pools.focus,c.sheet.karma===k,mmrEffective(c).health];})()");
    return (r[0] === 65 && r[1] === 10 && r[2] === true && r[3] === 100) || 'wired: ' + JSON.stringify(r);
  });
  check('[own] deleting an armor you are wearing carries the pools back', () => {
    const r = ev("(function(){var c=S.char;mmrLoadoutDelete(c.loadouts[0].id);"
      + "return [c.activeLoadout,c.blocks.pools.health,c.sheet.health,c.loadouts.length];})()");
    return (r[0] === 'base' && r[1] === 40 && r[2] === 75 && r[3] === 0) || JSON.stringify(r);
  });

  // ─── the migration, which matters more than any of the rest ────────────────
  check('[own] an old pointer save adopts once, and keeps a score it had changed', () => {
    const r = ev("(function(){"
      + "var old={systemId:'marvel-multiverse',name:'Old Storm',profile:'storm',"
      + "         blocks:{abilities:{melee:9,agility:3,resilience:3,vigilance:4,ego:4,logic:2}}};"
      + "var first=mmrMigrateChar(old);var p=mmrProfile('storm');"
      + "var again=mmrMigrateChar(old);"
      + "return [first===true,again===false,!!old.sheet,old.sheet.abilities.melee.score===9,"
      + "old.sheet.health===p.health,old.activeLoadout==='base',old.loadouts.length===0,"
      + "old.sheet.traits.length===p.traits.length];})()");
    return r.every(Boolean) || JSON.stringify(r);
  });
  check('[own] a migrated save is stamped against the BOOK, not against its own edits', () => {
    // Stamping the carried values would fire the drift notice on the player's own change
    // the first time they opened it.
    const r = ev("(function(){"
      + "var old={systemId:'marvel-multiverse',name:'x',profile:'storm',blocks:{abilities:{melee:9}}};"
      + "mmrMigrateChar(old);return mmrProfileDrift(old).length===0;})()");
    return r === true || 'the drift notice fires on a fresh migration';
  });

  // ─── the book changing under a copy ────────────────────────────────────────
  check('[own] a corrected book row offers itself and takes nothing by force', () => {
    // "One at a time" is the whole promise: taking the book's Health must not quietly
    // take the book's name and history back with it.
    const r = ev("(function(){var c=S.char;mmrOwnSet('health',500);c.profileFields.health='stale';"
      + "var d=mmrProfileDrift(c).map(function(x){return x.field});"
      + "var kept=c.sheet.health;mmrTakeBookField('health');"
      + "return [d.indexOf('health')>=0,kept===500,c.sheet.health===90,mmrProfileDrift(c).length===0,"
      + "c.sheet.realName==='ZZBASE',c.sheet.history==='ZZHIST',"
      + "c.sheet.abilities.melee.score===4];})()");
    return r.every(Boolean) || JSON.stringify(r);
  });
  check('[own] "keep mine" stops the notice without changing a value', () => {
    const r = ev("(function(){var c=S.char;c.sheet.health=999;c.profileFields.focus='stale';"
      + "mmrDismissDrift();return [c.sheet.health===999,mmrProfileDrift(c).length===0];})()");
    return r.every(Boolean) || JSON.stringify(r);
  });

  // ─── the report that reports and does not refuse ───────────────────────────
  check('[own] the report flags what the book itself gets wrong', () => {
    const r = ev("(function(){var e=mmrEffective(S.char);e.health=75;e.abilities.resilience.score=3;"
      + "var out=mmrLegalityReport(e);"
      + "return out.filter(function(x){return x.what==='Health'&&/90/.test(x.text)}).length;})()");
    return r === 1 || 'Health items: ' + r;
  });
  check('[own] a tiered power is its own chain, so the report is signal and not noise', () => {
    // Chapter 8 prints only the top tier. Without that rule this flagged 95 of the
    // book's 128 characters — a report nobody would read twice.
    const quiet = ev("mmrLegalityReport({rank:4,karma:0,health:10,focus:10,abilities:{},traits:[],tags:[],"
      + "powers:[{set:'Basic',name:'Mighty 3'}]}).filter(function(x){return /Mighty/.test(x.what+x.text)}).length");
    const loud = ev("mmrLegalityReport({rank:4,karma:0,health:10,focus:10,abilities:{},traits:[],tags:[],"
      + "powers:[{set:'x',name:'Mind Reading'}]}).filter(function(x){return /Telepathic Link/.test(x.text)}).length");
    return (quiet === 0 && loud === 1) || 'tiered ' + quiet + ', unmet ' + loud;
  });
  check('[own] a made-up name is reported rather than silently accepted', () => {
    const r = ev("mmrLegalityReport({rank:1,karma:0,health:10,focus:10,abilities:{},"
      + "traits:['Not A Trait'],tags:[],powers:[{set:'x',name:'Not A Power'}]})"
      + ".map(function(x){return x.text}).join(' | ')");
    return (/Not A Power/.test(r) && /Not A Trait/.test(r)) || r;
  });
  check('[own] nothing in the report changes the character', () => {
    const before = ev("JSON.stringify(S.char.sheet)");
    ev("mmrRunReport()");
    return ev("JSON.stringify(S.char.sheet)") === before || 'the report edited the sheet';
  });
  check('[own] what a reader gets is a copy, so reading cannot write', () => {
    // mmrEffective used to hand back the live sheet when no loadout was on, which made
    // every reader an accidental writer: the report adjusts a value to answer a what-if
    // and quietly rewrote the character it was reporting on.
    const r = ev("(function(){var c=S.char,e=mmrEffective(c);var was=c.sheet.health;"
      + "e.health=-1;e.traits.push('ZZALIAS');e.abilities.melee.score=-1;"
      + "return [e!==c.sheet,c.sheet.health===was,c.sheet.traits.indexOf('ZZALIAS')<0,"
      + "c.sheet.abilities.melee.score!==-1];})()");
    return r.every(Boolean) || JSON.stringify(r);
  });

  // ─── the surfaces that must not have moved ─────────────────────────────────
  check('[own] the Official tab still shows the book after a save has edited its copy', () => {
    ev("mmrClearReport();showTab('npcs');renderNPCs();");
    openLibrary();
    // Opened outright rather than by pressing: the card may already be open from Play
    // as Hero, and a press would close it.
    ev("_mmrOfficialQuery='Sunspot';_mmrOfficialKind='';_mmrOfficialOpen={'sunspot':true};mmrRepaintOfficial()");
    const t = list().textContent;
    if (t.indexOf('ZZBASE') >= 0 || t.indexOf('ZZSUIT') >= 0) return 'a save\'s edits leaked into the book';
    return (t.indexOf('Da Costa') >= 0 && /Discipline 1/.test(t)) || t.slice(0, 160);
  });
  check('[own] the roster mirror carries the edits, with nothing undefined', () => {
    ev("syncHeroToRoster();save()");
    const row = ev("S.npcs.filter(function(n){return n.fromHero&&n.profile==='sunspot'})[0]");
    if (!row) return 'no mirror';
    if (row.health !== 999) return 'health ' + row.health + ' — the mirror read the book';
    const bad = Object.keys(row).filter(k => row[k] === undefined);
    return !bad.length || 'undefined: ' + bad.join(', ');
  });
  check('[own] speeds round-trip through the one line they are printed as', () => {
    const r = ev("mmrSpeedText({speeds:mmrParseSpeeds('Run 6, Climb 3, Jump 30')})");
    const empty = ev("JSON.stringify(mmrParseSpeeds('nonsense'))");
    return (r === 'Run 6, Climb 3, Jump 30' && empty === '{}') || r + ' / ' + empty;
  });
  check('[own] the Edit switch is what opens the fields, and it is the shell\'s own', () => {
    ev("showTab('hero')");
    const read = doc.getElementById('hero-sheet').querySelectorAll('.mmr-in').length;
    ev("sysToggleEdit()");
    const open = doc.getElementById('hero-sheet').querySelectorAll('.mmr-in').length;
    ev("sysToggleEdit()");
    return (read === 0 && open > 20) || 'read-only ' + read + ' fields, editing ' + open;
  });
  // The numbers you play from are the biggest thing on the hero sheet: one box per
  // ability, Health and Focus their own boxes — not a small table in a third of the page.
  check('[layout] the hero sheet draws six ability boxes and the two tracks, reading and editing', () => {
    const look = () => {
      const s = doc.getElementById('hero-sheet');
      const abs = [...s.querySelectorAll('.mmr-band .mmr-ab')];
      return {
        heads: abs.map(a => a.querySelector('.mmr-ab-h').textContent.replace(/^./, '')).join(','),
        scored: abs.filter(a => a.querySelector('.mmr-ab-s').textContent.trim() || a.querySelector('.mmr-ab-s input')).length,
        tracks: [...s.querySelectorAll('.mmr-vband .mmr-vt-k')].map(k => k.textContent).slice(0, 2).join(','),
        table: !!s.querySelector('table.mmr-abil'),
        inputs: s.querySelectorAll('.mmr-band input').length,
      };
    };
    ev("_sysEdit=false;showTab('hero')");
    const read = look();
    ev("sysToggleEdit()");
    const edit = look();
    ev("sysToggleEdit()");
    const six = 'Melee,Agility,Resilience,Vigilance,Ego,Logic';
    const ok = read.heads === six && read.scored === 6 && read.tracks === 'Health,Focus' && !read.table && !read.inputs
      && edit.heads === six && edit.scored === 6 && edit.tracks === 'Health,Focus' && !edit.table && edit.inputs === 30;
    return ok || JSON.stringify({ read, edit });
  });
  // A contents page cost a sheet of paper on every print. Old saves hold toc:true as the
  // default they were given, so that key is dropped rather than honoured.
  check('[print] no contents page unless asked, even for a save that stored the old default', () => {
    const r = ev("(function(){var k=storeKey('print_prefs'),was=localStorage.getItem(k);"
      + "localStorage.setItem(k,JSON.stringify({items:[],opts:{toc:true}}));_prSel=null;prLoadPrefs();"
      + "var off=_prOpts.contents===false&&!('toc' in _prOpts)&&prPageCount()===0;"
      + "_prSel=null;if(was===null)localStorage.removeItem(k);else localStorage.setItem(k,was);prLoadPrefs();return off;})()");
    return r === true || 'contents page still on';
  });
  check('[print] the printed sheet opens with six ability boxes, then Health and Focus with room to write', () => {
    const h = ev('prBlockSheetHTML(S.char,{})');
    const d = new dom.window.DOMParser().parseFromString(h, 'text/html');
    const heads = [...d.querySelectorAll('.pr-band .pr-ab-h')].map(e => e.textContent.replace(/^./, '')).join(',');
    const tracks = [...d.querySelectorAll('.pr-vband .pr-vt .pr-vt-k')].slice(0, 2).map(e => e.textContent).join(',');
    const now = d.querySelectorAll('.pr-vt-now').length;
    const ok = heads === 'Melee,Agility,Resilience,Vigilance,Ego,Logic' && tracks === 'Health,Focus' && now === 2
      && h.indexOf(' / def ') < 0;
    return ok || JSON.stringify({ heads, tracks, now });
  });
  check('[layout] the Official tab\'s narrow card still uses the compact table', () => {
    const h = ev("mmrStatBlockHTML(mmrProfile('iron-man-tony-stark'),{})");
    return (h.indexOf('mmr-abil') >= 0 && h.indexOf('mmr-band') < 0) || 'the narrow block changed';
  });
  check('[print] the printed sheet is the armor you have on', () => {
    ev("mmrLoadoutNew('Mark L');mmrOwnSet('realName','ZZPRINT')");
    const h = ev('(function(){try{return prBlockSheetHTML(S.char,{});}catch(e){return "THREW: "+e.message;}})()');
    if (/^THREW/.test(h)) return h;
    return (h.indexOf('Mark L') >= 0 && h.indexOf('ZZPRINT') >= 0) || 'the page is not the armor';
  });
  // The title used to be the same words as the nav tab you pressed to get here.
  check('[title] the biggest line on the sheet is the hero, not the page', () => {
    ev("_sysEdit=false;showTab('hero')");
    const nm = ev("sysCharName(S.char)");
    const t = doc.querySelector('#hero-sheet .pg-title');
    if (!t) return 'no title at all';
    return (t.textContent.trim() === nm) || 'title says "' + t.textContent.trim() + '", hero is ' + nm;
  });
  check('[title] the page does not announce itself as a sheet', () => {
    const txt = doc.getElementById('hero-sheet').textContent;
    return !/Hero Sheet/i.test(txt) || 'the sheet still calls itself a Hero Sheet';
  });
  check('[title] reading, the name is printed once; editing, there is a box for it', () => {
    const nm = ev("sysCharName(S.char)");
    const vals = [...doc.querySelectorAll('#hero-sheet .id-val')].map(e => e.textContent.trim());
    if (vals.indexOf(nm) >= 0) return 'the name is printed twice while reading';
    ev("sysToggleEdit()");
    const boxes = [...doc.querySelectorAll('#hero-sheet .id-grid input')].map(e => e.value.trim());
    ev("sysToggleEdit()");
    return (boxes.indexOf(nm) >= 0) || 'editing, there is no field holding the name: ' + JSON.stringify(boxes);
  });
  check('[title] an unnamed hero gets a word, not an empty line', () => {
    const keep = ev("S.char.name");
    ev("S.char.name='';renderSysSheet()");
    const t = doc.querySelector('#hero-sheet .pg-title').textContent.trim();
    ev("S.char.name=" + JSON.stringify(keep) + ";renderSysSheet()");
    return (t.length > 3 && /hero/i.test(t)) || 'the title went to "' + t + '"';
  });
  check('[own] nothing in §5A threw', () => !errs.length || JSON.stringify(errs));

  // ─── the rules pass (rules.js, built from tools/book-rules/<book>.json) ─────────
  check('[rules] a later book\'s row wins and keeps the earlier one', () => {
    const r = ev("JSON.stringify([MMR_MANEUVERS['Once an Avenger'].book, Object.keys(MMR_MANEUVERS['Once an Avenger'].alt||{}).join(), MMR_CONDITIONS.Stunned.book, MMR_CONDITIONS.Stunned.updates, MMR_RULE_SECTIONS.henchmen.book, MMR_RULE_SECTIONS.henchmen.reprints])");
    return r === '["avengers","spiderverse","avengers","core","secretwars","avengers"]' || r;
  });
  check('[rules] every book\'s tables made it in', () => {
    const r = ev("JSON.stringify([!!MMR_GEAR['Night-Night Gun'], MMR_GEAR['Flash-bang Grenade'].ranged.bonus, !!MMR_VEHICLES['Thor\\'s Chariot'], !!MMR_VEHICLES['Pogo Plane'], MMR_MANEUVERS['Evil Plan'].villain, MMR_SCHOOLING.boxes.length, MMR_RULE_SECTIONS.starships.hqProfiles.length])");
    return r === '[true,"+1",true,true,true,10,8]' || r;
  });
  check('[rules] a later book\'s change to a core power shows under the power', () => {
    const e = ev("mmrPowerRule('Webcasting').rule.effect");
    const s = ev("mmrPowerRule('Hurled Shield Bash').rule.effect");
    const plain = ev("MMR_POWER_RULES['Webcasting'].effect");
    if (!/TN 16/.test(e) || !/Spider-Verse/.test(e)) return 'webbing note missing: ' + e.slice(-160);
    if (!/start of the thrower's next turn/.test(s)) return 'shield note missing';
    return !/TN 16/.test(plain) || 'the note was written into the book\'s own words';
  });
  check('[rules] Rank X and Secret Wars origins have a card', () => {
    const r = ev("JSON.stringify(['Monstrous: Marvel Zombie','Weird Science: Power Cosmic','Cosmic Being'].map(o => !!mmrOriginRule(o).rule))");
    return r === '[true,true,true]' || r;
  });
  check('[rules] a later book\'s note reaches the core character it names', () => {
    const r = ev("JSON.stringify([mmrProfileNotes('juggernaut').map(n => n.book).join(), mmrProfileNotes('magneto').length])");
    return r === '["xmen,avengers,avengers",2]' || r;
  });

  // ─── M8: building iconic items (items.js) and the shelves (shelf.js) ────────────
  const idoc = dom.window.document;
  check('[items] the catalogue: 88 items, and the book\'s arithmetic holds for all but five suits', () => {
    const r = JSON.parse(ev("JSON.stringify({n:Object.keys(MMR_ITEMS).length,off:Object.keys(MMR_ITEMS).filter(function(k){return mmrItemValue(MMR_ITEMS[k]).value!==MMR_ITEMS[k].value}).sort(),listed:MMR_ITEM_VALUE_DISAGREES.length,frozen:Object.isFrozen(MMR_ITEMS['Mjolnir'].powers)})"));
    const five = ["Doctor Doom's Armor", "Iron Man's Standard Armor", 'Iron Spider Armor', "Teen Immortus' Armor", 'War Machine Armor'];
    return (r.n === 88 && JSON.stringify(r.off) === JSON.stringify(five) && r.listed === 5 && r.frozen) || JSON.stringify(r);
  });
  // The books name who pays less, and why, and four of six agree. Two notes are the book's
  // slips: Mjolnir costs Thor 2 by its note, but the Core Rulebook's Thor lacks seven of its
  // lines, so it is 4; Juggernaut's Helmet costs him 1 "since he already has Uncanny 1", but
  // the Core Rulebook's Juggernaut prints no Uncanny at all, so it is 2.
  check('[items] an owner pays for what they do not already have, as the books\' own notes say', () => {
    const r = ev("JSON.stringify([['angel',\"Angel's Techno-Organic Wings\"],['blink-earth-295',\"Blink's Displacement-Field Daggers\"],['juggernaut',\"Juggernaut's Helmet\"],['magneto',\"Magneto's Helmet\"],['thor-thor-odinson','Tormod'],['thor-thor-odinson','Mjolnir']].map(function(x){return mmrItemOwnerCost(mmrCatalogItem(x[1]),mmrProfile(x[0])).cost}))");
    return r === '[1,1,2,1,2,4]' || r;
  });
  check('[items] every printed Weapon line reads into fields and writes back the same', () => {
    const bad = JSON.parse(ev("JSON.stringify(Object.keys(MMR_ITEMS).map(function(k){return mmrItemWeaponLine(MMR_ITEMS[k])}).filter(Boolean).filter(function(l){var w=mmrWeaponParse(l);return !w||JSON.stringify(mmrWeaponParse(mmrWeaponText(w)))!==JSON.stringify(w)}))"));
    return !bad.length || bad.join(' | ');
  });
  check('[items] every old Iconic Weapon power has a book item to switch to', () => {
    const r = JSON.parse(ev("JSON.stringify(MMR_PROFILES.flatMap(function(p){return p.powers.filter(function(x){return /^Iconic Weapon/.test(x.name)}).filter(function(x){return !mmrIconicWeaponMatch(x.name)}).map(function(x){return p.id})}))"));
    return !r.length || 'no match for ' + r.join(', ');
  });
  check('[items] on your own copy: switch, rename, borrow, lose, and the book stays as printed', () => {
    ev("mmrPlayProfile('thor-thor-odinson');_sysEdit=true;showTab('hero')");
    const offered = idoc.querySelectorAll('#hero-sheet .mmr-item-switch').length;
    ev("mmrItemSwitchWeapon(S.char.sheet.powers.filter(function(x){return /^Iconic Weapon/.test(x.name)})[0].name)");
    const id = ev("S.char.sheet.items[0].id");
    const pw = () => ev("JSON.stringify(S.char.sheet.powers.filter(function(x){return /^Iconic/.test(x.name)}).map(function(x){return x.name}))");
    const a = pw();
    ev("mmrItemSet(" + JSON.stringify(id) + ",'name','Mjolnir II')");
    const b = pw();
    ev("mmrItemSetHeld(" + JSON.stringify(id) + ",'borrowed')");
    const c = pw();
    ev("mmrItemSetHeld(" + JSON.stringify(id) + ",'owned');mmrItemSetLost(" + JSON.stringify(id) + ",true)");
    const lost = ev("mmrLegalityReport(mmrEffective(S.char)).some(function(x){return /is lost/.test(x.text)})");
    const book = ev("JSON.stringify([mmrProfile('thor-thor-odinson').items||null,MMR_ITEMS['Mjolnir'].powers.length,mmrProfile('thor-thor-odinson').powers.some(function(x){return /^Iconic Weapon/.test(x.name)})])");
    const ok = offered === 1 && a === '["Iconic Item: Mjolnir"]' && b === '["Iconic Item: Mjolnir II"]' && c === '[]' && lost && book === '[null,17,true]';
    ev("_sysEdit=false");
    return ok || JSON.stringify({ offered, a, b, c, lost, book });
  });
  check('[items] the builder\'s Power Value moves with a restriction, and typing does not repaint', () => {
    const id = ev("S.char.sheet.items[0].id");
    const before = ev("mmrItemValue(S.char.sheet.items[0]).value");
    ev("mmrItemListAdd(" + JSON.stringify(id) + ",'restrictions','Loud')");
    const after = ev("mmrItemValue(S.char.sheet.items[0]).value");
    const repaints = ev("(function(){var n=0,r=renderHero;renderHero=function(){n++;return r.apply(this,arguments)};try{mmrItemSet(" + JSON.stringify(id) + ",'note','typed');mmrItemWeaponSet(" + JSON.stringify(id) + ",'range','20')}finally{renderHero=r}return n})()");
    const line = ev("mmrItemWeaponLine(S.char.sheet.items[0])");
    return (before === 22 && after === 21 && repaints === 0 && /Reach\/20/.test(line)) || JSON.stringify({ before, after, repaints, line });
  });
  check('[items] nothing an item edit writes is undefined (one undefined wedges every Firebase save)', () => {
    const bad = ev("(function(){var out=[];(function walk(x,p){if(x===undefined){out.push(p);return}if(x&&typeof x==='object')Object.keys(x).forEach(function(k){walk(x[k],p+'.'+k)})})(S.char,'char');return out.join(',')})()");
    return !bad || bad;
  });
  check('[items] Tony in a book suit is the book\'s Iron Man in it, and taking it off is the base sheet', () => {
    ev("mmrPlayProfile('tony-stark');mmrItemWearFromCatalog('Hulkbuster Armor')");
    const same = ev("(function(){var e=mmrEffective(S.char),h=mmrProfile('iron-man-hulkbuster-armor');return JSON.stringify([e.rank,e.health,e.focus,e.abilities,e.damage,e.speeds])===JSON.stringify([h.rank,h.health,h.focus,h.abilities,h.damage,h.speeds])})()");
    const delta = ev("mmrLoadoutDelta(S.char,mmrActiveLoadout(S.char)).some(function(d){return d.how==='add'&&d.text==='Hulkbuster Armor'})");
    ev("mmrLoadoutActivate('base')");
    const off = ev("JSON.stringify([mmrEffective(S.char).rank,(mmrEffective(S.char).items||[]).length])");
    return (same && delta && off === '[2,0]') || JSON.stringify({ same, delta, off });
  });
  check('[shelf] the Items and Vehicles shelves: every item, every vehicle and starship', () => {
    ev("_npcTab='items';showTab('npcs');renderNPCs()");
    const items = idoc.querySelectorAll('#mmr-shelf-items .npc-card').length;
    ev("_npcTab='vehicles';renderNPCs()");
    const rides = idoc.querySelectorAll('#mmr-shelf-vehicles .npc-card').length;
    const want = ev("Object.keys(MMR_VEHICLES).length+mmrStarships().length");
    const types = ev("npcKinds().filter(function(k){return k.render}).map(function(k){return k.id}).join()");
    return (items === 88 && rides === want && want === 33 && types === 'official,items,vehicles') || JSON.stringify({ items, rides, want, types });
  });
  check('[shelf] a starship on the table carries its traits with their rules, and a vehicle on a hero prints', () => {
    ev("mmrRideToTable('starship','Milano')");
    const row = JSON.parse(ev("JSON.stringify(S.npcs[S.npcs.length-1])"));
    const body = ev("SYS.npc.bodyExtra(S.npcs[S.npcs.length-1])");
    ev("mmrRideGive('vehicle',\"Captain America's Motorcycle\")");
    const printed = ev("mmrSheetPrintHTML(S.char).indexOf(\"Captain America's Motorcycle\")>=0");
    const ok = row.type === 'other' && row.starship === 'Milano' && row.health === 400 && /Star Drive/.test(row.hqTraits)
      && /Downtime/.test(body) && /Plasma Cannons/.test(body) && printed && !Object.keys(row).some(k => row[k] === undefined);
    return ok || JSON.stringify({ row, body: body.length, printed });
  });
  // ─── what the three reviewers found (2026-12-04) ───────────────────────────────
  check('[shelf] saving a vehicle row in the Builder keeps its book link and invents no stats', () => {
    const i = ev("S.npcs.map(function(n){return n.starship}).lastIndexOf('Milano')");
    ev("openFullNPCBuilder(" + i + ");sysNpcSet('health',350);saveSysNPC()");
    const row = JSON.parse(ev("JSON.stringify(S.npcs[" + i + "])"));
    const tab = ev("npcTab()");
    return (row.starship === 'Milano' && row.health === 350 && !('focus' in row) && !('karma' in row) && !('_defaulted' in row) && row.type === 'other' && tab === 'cast')
      || JSON.stringify({ row, tab });
  });
  check('[shelf] the Helicarrier keeps both halves of its DR, and a starship\'s rank is the team\'s', () => {
    const r = JSON.parse(ev("JSON.stringify(mmrRideRow('vehicle',mmrVehicle('Helicarrier')))"));
    const s = JSON.parse(ev("JSON.stringify(mmrRideRow('starship',mmrStarship('Milano')))"));
    return (r.healthDR === -4 && r.focusDR === -4 && !('rank' in s) && /Rank \d team/.test(s.notes)) || JSON.stringify({ r, s });
  });
  check('[shelf] Give on the Items shelf says what it did, and names the hero', () => {
    ev("mmrPlayProfile('tony-stark');_npcTab='items';showTab('npcs');renderNPCs();_mmrShelfOpen['item:Tormod']=true;mmrShelfRepaint()");
    const btn = [...idoc.querySelectorAll('#mmr-shelf-items button')].filter(b => /^Give/.test(b.textContent))[0];
    const label = btn ? btn.textContent : '';
    ev("mmrShelfGiveItem('Tormod')");
    const msg = (idoc.getElementById('mmr-shelf-msg') || {}).textContent || '';
    const again = [...idoc.querySelectorAll('#mmr-shelf-items button')].filter(b => /^Give/.test(b.textContent))[0];
    return (/Iron Man|Tony/.test(label) && /Added Tormod/.test(msg) && again && /another/.test(again.textContent)) || JSON.stringify({ label, msg });
  });
  check('[shelf] search folds a phone\'s curly apostrophe, and the vehicles search reads tags and traits', () => {
    ev("_mmrShelfQ.items='thor’s';_mmrShelfQ.vehicles='star drive';_npcTab='items';renderNPCs()");
    const items = idoc.querySelectorAll('#mmr-shelf-items .npc-card').length;
    ev("_npcTab='vehicles';renderNPCs()");
    const rides = idoc.querySelectorAll('#mmr-shelf-vehicles .npc-card').length;
    ev("_mmrShelfQ.items='';_mmrShelfQ.vehicles=''");
    return (items > 0 && rides > 0) || JSON.stringify({ items, rides });
  });
  check('[items] two items by one name share one power line, and removing one keeps it', () => {
    ev("mmrPlayProfile('tony-stark');mmrItemAdd('Tormod');mmrItemAdd('Tormod')");
    const n = () => ev("S.char.sheet.powers.filter(function(x){return x.name==='Iconic Item: Tormod'}).length");
    const a = n();
    ev("mmrItemRemove(S.char.sheet.items.filter(function(x){return x.name==='Tormod'})[0].id)");
    const b = n();
    ev("mmrItemRemove(S.char.sheet.items.filter(function(x){return x.name==='Tormod'})[0].id)");
    return (a === 1 && b === 1 && n() === 0) || JSON.stringify({ a, b, c: n() });
  });
  check('[items] renaming through another item\'s name does not take its power', () => {
    ev("mmrPlayProfile('tony-stark');mmrItemAdd('Tormod');mmrItemAdd('')");
    const id = ev("S.char.sheet.items[S.char.sheet.items.length-1].id");
    ['', 'T', 'Tormod', 'Tormod R', 'Tormod Replica'].forEach(v => ev("mmrItemSet(" + JSON.stringify(id) + ",'name'," + JSON.stringify(v) + ")"));
    const pw = ev("JSON.stringify(S.char.sheet.powers.filter(function(x){return /^Iconic Item/.test(x.name)}).map(function(x){return x.name}).sort())");
    return pw === '["Iconic Item: Tormod","Iconic Item: Tormod Replica"]' || pw;
  });
  check('[items] a book power that names its item loosely still counts as its power', () => {
    const yes = ev("[mmrItemHasPower({powers:[{name:'Iconic Item: Ball & Chain'}]},\"Absorbing Man's Ball & Chain\"),mmrItemHasPower({powers:[{name:'Iconic Item: The Bloodaxe'}]},'Bloodaxe (New)'),mmrItemHasPower({powers:[{name:\"Iconic Item: Captain America (Earth-9907)'s Shield\"}]},\"Captain America's Shield\")].join()");
    const no = ev("mmrItemHasPower({powers:[{name:\"Iconic Item: Captain America's Shield\"}]},\"U.S.Agent's Shield\")");
    return (yes === 'true,true,true' && no === false) || JSON.stringify({ yes, no });
  });
  check('[items] typing in one weapon box never wipes the others', () => {
    ev("mmrPlayProfile('thor-thor-odinson');_sysEdit=true;showTab('hero');mmrItemSwitchWeapon(S.char.sheet.powers.filter(function(x){return /^Iconic Weapon/.test(x.name)})[0].name)");
    const id = ev("S.char.sheet.items[0].id");
    const type = (k, v) => { const el = idoc.getElementById('mmr-w-' + k + '-' + id); el.value = v; ev("mmrItemWeaponSet(" + JSON.stringify(id) + "," + JSON.stringify(k) + "," + JSON.stringify(v) + ")"); };
    const w0 = ev("JSON.stringify(mmrWeaponParse(mmrItemWeaponLine(S.char.sheet.items[0])))");
    type('melee', '+'); type('melee', '+2'); type('reach', ''); type('reach', 'Reach 2');
    const w = JSON.parse(ev("JSON.stringify(mmrWeaponParse(mmrItemWeaponLine(S.char.sheet.items[0])))"));
    ev("_sysEdit=false");
    return (w.melee === '+2' && w.range === 'Unlimited' && w.reach === 'Reach 2' && w.agility === JSON.parse(w0).agility) || JSON.stringify({ w0, w });
  });
  check('[items] a duplicated suit loadout is its own suit', () => {
    ev("mmrPlayProfile('thor-thor-odinson');mmrItemWearFromCatalog('War Machine Armor');mmrLoadoutDuplicate(S.char.activeLoadout)");
    const ids = ev("JSON.stringify(S.char.loadouts.map(function(l){return l.add.items[0].id}))");
    const [a, b] = JSON.parse(ids);
    ev("mmrItemSet(" + JSON.stringify(b) + ",'note','the copy')");
    const notes = ev("JSON.stringify(S.char.loadouts.map(function(l){return l.add.items[0].note===  'the copy'}))");
    return (a !== b && notes === '[false,true]') || JSON.stringify({ ids, notes });
  });
  check('[items] deleting a suit\'s loadout puts the suit back on the sheet', () => {
    ev("mmrPlayProfile('thor-thor-odinson');mmrItemWearFromCatalog('War Machine Armor');mmrLoadoutDelete(S.char.activeLoadout)");
    return ev("JSON.stringify([S.char.loadouts.length,(S.char.sheet.items||[]).map(function(x){return x.name})])") === '[0,["War Machine Armor"]]'
      || ev("JSON.stringify([S.char.loadouts.length,(S.char.sheet.items||[]).map(function(x){return x.name})])");
  });
  check('[items] in a suit, Karma follows rank, Initiative follows Vigilance, and Sturdy is Health DR', () => {
    ev("mmrPlayProfile('tony-stark');mmrItemWearFromCatalog('Hulkbuster Armor')");
    const hb = ev("mmrEffective(S.char).karma===mmrProfile('iron-man-hulkbuster-armor').karma");
    const rep = ev("mmrLegalityReport(mmrEffective(S.char)).some(function(x){return /^Karma/.test(x.text)})");
    ev("mmrPlayProfile('tony-stark');mmrItemWearFromCatalog(\"Iron Man's Model Nil Armor\")");
    const e = JSON.parse(ev("JSON.stringify((function(){var e=mmrEffective(S.char),b=S.char.sheet;return {k:e.karma,r:e.rank,bk:b.karma,br:b.rank,i:e.init,bi:b.init,v:e.abilities.vigilance.score,bv:b.abilities.vigilance.score}})())"));
    return (hb && !rep && e.k === e.bk + (e.r - e.br) && e.i === e.bi + (e.v - e.bv)) || JSON.stringify({ hb, rep, e });
  });
  check('[items] a magic suit worn as a loadout brings Magic Item Reliance, not Tech', () => {
    ev("mmrPlayProfile('thor-thor-odinson');mmrItemWearFromCatalog(\"Doctor Doom's Armor\")");
    return ev("JSON.stringify(mmrActiveLoadout(S.char).add.traits)") === '["Magic Item Reliance"]' || ev("JSON.stringify(mmrActiveLoadout(S.char).add.traits)");
  });
  check('[items] a book note about one character stays with that character', () => {
    ev("mmrPlayProfile('tony-stark');mmrItemAdd(\"Magneto's Helmet\")");
    const tony = ev("S.char.sheet.items.filter(function(x){return x.name===\"Magneto's Helmet\"})[0].note");
    ev("mmrPlayProfile('magneto');mmrItemAdd(\"Magneto's Helmet\")");
    const mag = ev("(S.char&&S.char.sheet&&S.char.sheet.items||[]).filter(function(x){return x.name===\"Magneto's Helmet\"}).map(function(x){return x.note})[0]||''");
    return (!/Core Rulebook's Magneto/.test(tony) && /Core Rulebook's Magneto/.test(mag)) || JSON.stringify({ tony, mag });
  });
  // ─── Tony Stark out of the armour, and his suits (Avengers pp. 116–118, 242) ─────
  check('[suits] a new Tony Stark starts out of the armour, with his four suits as loadouts', () => {
    ev("mmrPlayProfile('tony-stark');_sysEdit=false;showTab('hero')");
    const los = ev("JSON.stringify(S.char.loadouts.map(function(l){return l.name}))");
    const st = ev("JSON.stringify([S.char.activeLoadout,mmrEffective(S.char).rank])");
    return (los === JSON.stringify(["Iron Man's Model Nil Armor", "Iron Man's Standard Armor", "Iron Man's Mysterium Armor", 'Hulkbuster Armor']) && st === '["base",2]') || JSON.stringify({ los, st });
  });
  check("[suits] putting one on is the book's Iron Man in it, and Take off is on the bar and on the suit", () => {
    ev("mmrLoadoutActivate(S.char.loadouts.filter(function(l){return l.name==='Hulkbuster Armor'})[0].id)");
    const same = ev("(function(){var e=mmrEffective(S.char),h=mmrProfile('iron-man-hulkbuster-armor');return JSON.stringify([e.rank,e.health,e.focus,e.karma,e.abilities,e.damage])===JSON.stringify([h.rank,h.health,h.focus,h.karma,h.abilities,h.damage])})()");
    const offs = [...idoc.querySelectorAll('#hero-sheet button')].filter(b => b.textContent.trim() === 'Take off');
    const bar = offs.some(b => b.closest('.mmr-lo-bar'));
    const card = offs.some(b => b.closest('.mmr-item'));
    const puts = [...idoc.querySelectorAll('#hero-sheet .mmr-item button')].filter(b => b.textContent.trim() === 'Put on').length;
    offs.filter(b => b.closest('.mmr-item'))[0].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    const after = ev("JSON.stringify([S.char.activeLoadout,mmrEffective(S.char).rank])");
    return (same && bar && card && puts === 3 && after === '["base",2]') || JSON.stringify({ same, bar, card, puts, after });
  });
  check('[suits] the Official card shows his suits, "iron man" finds him, and the Core Iron Man points to him', () => {
    const suits = ev("mmrProfileSuitsHTML('tony-stark')");
    ev("_mmrOfficialQuery='iron man'");
    const found = ev("mmrOfficialMatches().map(function(p){return p.id}).indexOf('tony-stark')>=0");
    ev("_mmrOfficialQuery=''");
    const note = ev("mmrProfileNotesHTML('iron-man-tony-stark')");
    return ((suits.match(/In it, Tony Stark is Rank/g) || []).length === 4 && found && /pp\. 116-118/.test(note) && /Hulkbuster/.test(note))
      || JSON.stringify({ suits: suits.length, found, note: note.length });
  });
  // The Core Rulebook's Iron Man (p. 189) is Tony in the Standard Armor with the armour's powers
  // printed as his own: a copy splits, so they show once, on the suit, and never bare.
  const powerCount = () => [...idoc.querySelectorAll('#hero-sheet .mmr-card')].map(c => (c.textContent.match(/Elemental Push/g) || []).length).filter(Boolean);
  check('[suits] a new Core Iron Man opens in the Standard Armor, its powers on the suit alone', () => {
    ev("mmrPlayProfile('iron-man-tony-stark');_sysEdit=false;showTab('hero');renderHero()");
    const r = ev(`(function(){var c=S.char,b=c.sheet,e=mmrEffective(c),p=mmrProfile('iron-man-tony-stark');return JSON.stringify([
      (mmrActiveLoadout(c)||{}).name,b.rank,b.powers.map(function(x){return x.name}).join(','),
      JSON.stringify([e.rank,e.health,e.focus,e.karma,e.abilities,e.damage])===JSON.stringify([p.rank,p.health,p.focus,p.karma,p.abilities,p.damage]),
      c.loadouts.length])})()`);
    const counts = JSON.stringify(powerCount());
    return (r === JSON.stringify(["Iron Man's Standard Armor", 2, 'Brilliance 2,Combat Trickery,Discipline 1,Slow-Motion Dodge', true, 4]) && counts === '[1]') || r + ' ' + counts;
  });
  check('[suits] taking the Standard Armor off leaves Tony without its powers', () => {
    ev("mmrLoadoutActivate('base');renderHero()");
    const r = ev("JSON.stringify([mmrEffective(S.char).rank,mmrEffective(S.char).powers.some(function(x){return /Elemental|Flight/.test(x.name)})])");
    return (r === '[2,false]' && powerCount().length === 0) || r + ' ' + JSON.stringify(powerCount());
  });
  check('[suits] an older Core copy wearing the armour splits once, keeping what the player changed', () => {
    const r = ev(`(function(){var p=mmrProfile('iron-man-tony-stark'),c=S.char;c.sheet=mmrSheetFromProfile(p);c.loadouts=[];c.activeLoadout='base';delete c.suitSplit;
      c.sheet.history='ZZMINE';c.sheet.powers.push({set:'Basic',name:'Sturdy 1'});c.sheet.abilities.logic={score:7,def:17,check:7};
      var it=mmrItemCopy(mmrCatalogItem("Iron Man's Standard Armor"),c);it.held='owned';it.note='ZZNOTE';c.sheet.items=[it];
      var b=mmrOwnSheet(c),lo=mmrActiveLoadout(c),again=mmrSplitInSuit(c);
      return JSON.stringify([lo&&lo.name,lo&&lo.add.items[0].note,(b.items||[]).length,b.history,b.powers.some(function(x){return x.name==='Sturdy 1'}),
        b.powers.some(function(x){return x.name==='Elemental Push'}),b.abilities.logic.score,b.abilities.melee.score,again,c.loadouts.length])})()`);
    ev('renderHero()');
    return (r === JSON.stringify(["Iron Man's Standard Armor", 'ZZNOTE', 0, 'ZZMINE', true, false, 7, 1, false, 4]) && JSON.stringify(powerCount()) === '[1]') || r;
  });
  check('[suits] the Avengers in-suit cards, which print the suit in a box, stay as printed', () => {
    const r = ev("(function(){var c=mmrCharFromProfile(mmrProfile('iron-man-hulkbuster-armor'));return JSON.stringify([!!c.suitSplit,c.sheet.items.length,c.sheet.rank,c.loadouts.length])})()");
    return r === '[false,1,6,0]' || r;
  });
  check('[suits] an older Tony copy, made before the suits came with him, is offered them once', () => {
    ev("mmrPlayProfile('tony-stark');_sysEdit=false;showTab('hero')");
    ev("S.char.loadouts=[];S.char.activeLoadout='base';renderHero()");
    const btn = [...idoc.querySelectorAll('#hero-sheet button')].filter(b => b.textContent.trim() === 'Add them as loadouts')[0];
    if (btn) btn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    const n = ev("S.char.loadouts.length");
    const again = [...idoc.querySelectorAll('#hero-sheet button')].some(b => b.textContent.trim() === 'Add them as loadouts');
    return (btn && n === 4 && !again && ev("S.char.activeLoadout") === 'base') || JSON.stringify({ btn: !!btn, n, again });
  });
  check('[printings] a card names the same person\'s other printings, and nothing generic', () => {
    const ids = id => ev("mmrPrintings(" + JSON.stringify(id) + ").map(function(p){return p.id}).join()");
    const tony = ids('iron-man-tony-stark'), tc = ids('black-panther-t-challa'), ock = ids('doctor-octopus-otto-octavius');
    const agent = ids('hydra-agent'), unknown = ids('mandarin');
    ev("mmrOfficialShow('tony-stark')");
    const open = ev("_npcTab==='official'&&_mmrOfficialOpen['tony-stark']===true&&mmrOfficialMatches().some(function(p){return p.id==='tony-stark'})");
    ev("_mmrOfficialQuery=''");
    const ok = /tony-stark/.test(tony) && /iron-man-hulkbuster-armor/.test(tony) && /black-panther-t-challa-avengers/.test(tc)
      && ock.split(',').length === 3 && agent === '' && !/forge|ikaris/.test(unknown) && open;
    return ok || JSON.stringify({ tony, tc, ock, agent, unknown, open });
  });
  check('[items] nothing in M8 threw', () => !errs.length || JSON.stringify(errs));

  // ── d616 (dice.js) ─────────────────────────────────────────────────────────
  // A fresh table with Miles Morales on the sheet. Every roll below fixes the faces that
  // land, so each check is the book's own arithmetic and not a sample of it.
  const dw = await bootWith({});
  const dv = s => dw.eval(s);
  const ddoc = dw.document;
  dw.confirm = () => true;
  dv("loadUniverses();if(!U.universes.length)createUniverse('T');mmrPlayProfile('spider-man-miles-morales');showTab('hero');");
  const roll = (faces, opts) => dv('mmrDiceFix(' + JSON.stringify(faces) + ');JSON.parse(JSON.stringify(mmrResolve(' + JSON.stringify(opts || {}) + ')))');
  const agent = { kind: 'attack', name: 'Punch', value: 1 };
  check('[d616] M counts as 6 and makes the roll Fantastic (p. 14: 3 M 2 +1 against 10)', () => {
    const d = roll([3, 1, 2], { entry: agent, tn: 10 });
    return (d.total === 12 && d.marvel === 'M' && d.degree.id === 'fsuccess') || JSON.stringify(d);
  });
  check('[d616] a Fantastic roll under the target number is a Fantastic failure (p. 15: 1 M 1)', () => {
    const d = roll([1, 1, 1], { entry: agent, tn: 10 });
    return (d.total === 9 && d.degree.id === 'ffail' && d.success === false) || JSON.stringify(d);
  });
  check('[d616] plain success and plain failure', () => {
    const a = roll([4, 2, 5], { entry: agent, tn: 12 }), b = roll([4, 2, 4], { entry: agent, tn: 12 });
    return (a.degree.id === 'success' && b.degree.id === 'fail') || JSON.stringify([a.degree, b.degree]);
  });
  check('[d616] 6 M 6 succeeds against anything and ignores trouble (p. 15)', () => {
    const d = roll([6, 1, 6], { entry: agent, tn: 99, adv: -2 });
    return (d.ultimate && d.success === true && d.degree.id === 'ultimate' && d.ignored === 2 && !d.steps.length) || JSON.stringify(d);
  });
  check('[d616] trouble rerolls the best die, M first, and keeps the worse (p. 16: 6 M 5 becomes 6 2 5)', () => {
    const d = roll([6, 1, 5, 2], { adv: -1 });
    return (d.dice.join() === '6,2,5' && d.sum === 13 && !d.fantastic && d.edges === 0) || JSON.stringify(d);
  });
  check('[d616] double trouble rerolls whatever is best each time (p. 16: 2 M 5 ends 2 2 5)', () => {
    const d = roll([2, 1, 5, 2, 6], { adv: -2 });
    return (d.dice.join() === '2,2,5' && d.sum === 9 && d.steps.length === 2 && d.steps[1].i === 2 && d.steps[1].kept === 5) || JSON.stringify(d);
  });
  check('[d616] an edge is not spent for you: the roll waits for a die to be tapped', () => {
    const d = roll([1, 5, 2], { entry: agent, tn: 10, adv: 1 });
    return (d.edges === 1 && d.total === 9 && d.degree.id === 'fail' && !d.steps.length) || JSON.stringify(d);
  });
  check('[d616] tapping a die rerolls it and keeps the better (p. 16: the 1 becomes a 5, 13 hits)', () => {
    dv("mmrDiceFix([1,5,2]);sysRollSkill('',{adv:1,bonus:1,extra:{tn:10}});mmrDiceFix([5]);mmrEdgeReroll(0);");
    const d = dv('JSON.parse(JSON.stringify(S.dice))');
    return (d.dice.join() === '5,5,2' && d.total === 13 && d.degree.id === 'success' && d.edges === 0) || JSON.stringify(d);
  });
  check('[d616] an edge reroll that comes up worse changes nothing, and a second tap does nothing', () => {
    dv("mmrDiceFix([4,5,2]);sysRollSkill('',{adv:1});mmrDiceFix([2]);mmrEdgeReroll(0);mmrDiceFix([6]);mmrEdgeReroll(0);mmrDiceFix([]);");
    const d = dv('JSON.parse(JSON.stringify(S.dice))');
    return (d.dice.join() === '4,5,2' && d.steps.length === 1 && d.edges === 0) || JSON.stringify(d);
  });
  check('[d616] rerolling the Marvel die into an M is kept, and is Fantastic', () => {
    dv("mmrDiceFix([4,6,2]);sysRollSkill('',{adv:1,extra:{tn:10}});mmrDiceFix([1]);mmrEdgeReroll(1);");
    const d = dv('JSON.parse(JSON.stringify(S.dice))');
    return (d.marvel === 'M' && d.sum === 12 && d.degree.id === 'fsuccess') || JSON.stringify(d);
  });
  check('[d616] a roll the save keeps holds no undefined, and carries a name for the table', () => {
    const r = dv("mmrDiceFix([2,3,4]);sysRollSkill(mmrRollRef('check','melee'));(function(){var bad=[];JSON.stringify(S.dice,function(k,v){if(v===undefined)bad.push(k);return v;});"
      + "return [bad.join(),S.dice.skill,S.dice.total];})()");
    return (r[0] === '' && r[1] === 'Melee check' && r[2] === 9 + 4) || JSON.stringify(r);
  });
  check('[d616] damage is the Marvel die times the multiplier plus the ability, doubled on a Fantastic success (p. 34)', () => {
    const e = dv("rollFind(mmrRollRef('attack','melee'))");
    const hit = roll([4, 6, 2], { entry: e, tn: 10 }), fan = roll([4, 1, 2], { entry: e, tn: 10 }), miss = roll([1, 2, 1], { entry: e, tn: 30 });
    return (e.dmg.mult === 4 && e.dmg.flat === 3 && hit.dmg.amount === 27 && fan.dmg.amount === 54 && miss.success === false)
      || JSON.stringify([e.dmg, hit.dmg, fan.dmg, miss.success]);
  });
  check('[d616] damage reduction comes off the multiplier, and under 1 there is no damage at all (p. 35)', () => {
    const e = dv("rollFind(mmrRollRef('attack','melee'))");
    const two = roll([4, 6, 2], { entry: e, tn: 10, dr: 2 }), four = roll([4, 6, 2], { entry: e, tn: 10, dr: 4 });
    return (two.dmg.amount === 15 && four.dmg.none === true && four.dmg.amount === 0) || JSON.stringify([two.dmg, four.dmg]);
  });
  check('[d616] the roll list is the hero\'s own: checks, attacks, powers, initiative, recovery', () => {
    const r = dv("(function(){var l=rollEntries(),g={};l.forEach(function(e){g[e.group]=(g[e.group]||0)+1});"
      + "var web=l.filter(function(e){return e.name==='Webcasting'})[0],ini=rollFind(mmrRollRef('init','init')),ag=rollFind(mmrRollRef('check','agility'));"
      + "return {g:g,web:web&&[web.abil,web.vs,web.value,!!web.dmg],ini:[ini.value,ini.adv],ag:ag.value,flat:rollFind('')===null};})()");
    return (r.g.Checks === 6 && r.g.Attacks >= 2 && r.g.Powers >= 1 && r.g.Combat === 3
      && r.web && r.web.join() === 'agility,agility,5,false' && r.ini.join() === '2,1' && r.ag === 5) || JSON.stringify(r);
  });
  check('[d616] a power\'s own words say what to roll and against which defense', () => {
    const r = dv("(function(){var f=function(n){var p=mmrPowerRoll(MMR_POWER_RULES[n].effect);return p?[p.abil,p.vs,p.attack,p.damage,p.adv].join():'none'};"
      + "return [f('Telekinetic Attack'),f('Elemental Burst'),f('Webcasting'),f('Mighty 1'),f('Spider-Sense')];})()");
    return (r[0] === 'logic,melee,true,true,0' && r[1] === 'agility,agility,true,true,0' && r[2] === 'agility,agility,true,false,0'
      && r[3] === 'none' && r[4] === 'none') || JSON.stringify(r);
  });
  check('[d616] every power the parser reads names a real ability, and an edge only where the text gives one', () => {
    const r = dv("(function(){var n=0,bad=[],edge=0;Object.keys(MMR_POWER_RULES).forEach(function(k){var p=mmrPowerRoll(MMR_POWER_RULES[k].effect);if(!p)return;n++;"
      + "if(!MMR_ABILITY_NAME[p.abil]||(p.vs&&!MMR_ABILITY_NAME[p.vs]))bad.push(k);if(p.adv)edge++;});return [n,bad.join(),edge];})()");
    return (r[0] >= 80 && r[1] === '' && r[2] >= 5) || JSON.stringify(r);
  });
  check('[d616] initiative has no target number, and a Fantastic one is the bonus round (p. 27)', () => {
    const e = dv("rollFind(mmrRollRef('init','init'))");
    const a = roll([3, 4, 2], { entry: e, tn: 15 }), b = roll([3, 1, 2], { entry: e });
    return (a.tn === 0 && a.total === 11 && a.degree.id === 'init' && b.degree.id === 'bonus') || JSON.stringify([a, b]);
  });
  check('[karma] a point after the roll buys one edge, and only one a check (p. 20)', () => {
    const r = dv("(function(){var k0=mmrKarmaNow(S.char);mmrDiceFix([2,3,2]);sysRollSkill(mmrRollRef('check','melee'),{extra:{tn:20}});"
      + "mmrKarmaEdge();var k1=mmrKarmaNow(S.char),e1=S.dice.edges;mmrDiceFix([6]);mmrEdgeReroll(0);mmrKarmaEdge();"
      + "return [k0,k1,e1,S.dice.edges,mmrKarmaNow(S.char),S.dice.dice.join(),S.dice.karmaSpent];})()");
    return (r[0] === 3 && r[1] === 2 && r[2] === 1 && r[3] === 0 && r[4] === 2 && r[5] === '6,3,2' && r[6] === true) || JSON.stringify(r);
  });
  check('[karma] a recovery costs a point, takes no second one, and gives the Marvel die × Rank + the ability, doubled when Fantastic (p. 36)', () => {
    // The book's example is Rank 4 with Resilience 3: 6 × 4 + 3 = 27, doubled to 54. Miles is Rank 3.
    const r = dv("(function(){mmrDiceFix([2,1,5]);sysRollSkill(mmrRollRef('recover','health'));var d=S.dice,k=mmrKarmaNow(S.char);mmrKarmaEdge();"
      + "return [d.tn,d.total,d.success,d.rec.base,d.rec.amount,d.paid,k,mmrKarmaNow(S.char),d.edges];})()");
    const bp = dv("mmrDiceFix([2,1,5]);(function(){var d=mmrScore({dice:[2,1,5],steps:[],kind:'recover',value:3,mod:0,tn:10,rec:{pool:'Health',rank:4,flat:3}});return [d.total,d.rec.base,d.rec.amount];})()");
    dv('mmrDiceFix([])');
    return (r.join() === '10,16,true,21,42,true,1,1,0' && bp.join() === '16,27,54') || JSON.stringify([r, bp]);
  });
  check('[karma] the counter lives beside the sheet, resets to full, and never writes undefined', () => {
    const r = dv("(function(){mmrKarmaAdd(-1);var a=S.char.blocks.pools.karma;mmrKarmaReset();return [a,'karma' in S.char.blocks.pools,mmrKarmaNow(S.char),S.char.sheet.karma];})()");
    return (r[0] === 0 && r[1] === false && r[2] === 3 && r[3] === 3) || JSON.stringify(r);
  });
  check('[d616] the sheet carries a die beside each ability, power and initiative, and none while editing', () => {
    dv("renderHero()");
    const refs = [...ddoc.querySelectorAll('#hero-sheet .mmr-die')].map(b => b.dataset.r);
    const known = dv('rollEntries().map(function(e){return e.ref})');
    const stray = refs.filter(r => known.indexOf(r) < 0);
    dv("sysToggleEdit()");
    const editing = ddoc.querySelectorAll('#hero-sheet .mmr-die').length;
    dv("sysToggleEdit()");
    const need = ['check:mmr:melee', 'attack:mmr:melee', 'check:mmr:logic', 'init:mmr:init', 'power:mmr:Webcasting'];
    return (need.every(r => refs.indexOf(r) >= 0) && !stray.length && editing === 0) || JSON.stringify({ refs, stray, editing });
  });
  check('[d616] tapping a die opens the roller on that roll, with the edge its text grants', () => {
    const btn = [...ddoc.querySelectorAll('#hero-sheet .mmr-die')].find(b => b.dataset.r === 'init:mmr:init');
    btn.click();
    const pop = ddoc.getElementById('shell-pop');
    const sel = ddoc.getElementById('sp-skill'), adv = ddoc.getElementById('sp-adv'), tn = ddoc.getElementById('sp-tn');
    return (pop && pop.classList.contains('open') && sel.value === 'init:mmr:init' && adv.value === '1' && tn.disabled === true)
      || JSON.stringify({ open: pop && pop.className, sel: sel && sel.value, adv: adv && adv.value });
  });
  check('[d616] the result offers the dice as buttons while an edge is unspent, and tapping one spends it', () => {
    dv("mmrDiceFix([2,3,4])");
    [...ddoc.querySelectorAll('#shell-pop button')].find(b => /ROLL/.test(b.textContent)).click();
    const res = ddoc.getElementById('sp-result');
    const live = res.querySelectorAll('button.mmr-d').length;
    dv("mmrDiceFix([6])");
    res.querySelector('button.mmr-d').click();
    const after = ddoc.getElementById('sp-result');
    const r = dv('[S.dice.dice.join(),S.dice.edges,S.dice.total]');
    dv("mmrDiceFix([]);rollPopClose()");
    return (live === 3 && after.querySelectorAll('button.mmr-d').length === 0 && r.join() === '6,3,4,0,15' && /Edge: rerolled/.test(after.textContent))
      || JSON.stringify({ live, r, text: after.textContent.slice(0, 160) });
  });
  check('[d616] a Challenging target number is 10 + Rank, moved by the adjective (p. 13: Ridiculous for Rank 4 is 18)', () => {
    dv("showTab('dice')");
    const g = f => ddoc.getElementById('sd-' + f);
    g('tnpick').value = 'rank:4'; g('adj').value = '4';
    dv("mmrDiceTnPick('sd')");
    const tn = g('tn').value;
    const read = dv("mmrDiceReadForm('sd')");
    return (tn === '18' && read.tn === 18 && read.vsName === 'Ridiculous for Rank 4') || JSON.stringify({ tn, read });
  });
  check('[d616] an attack can be aimed at a Narrator character: their defense, their damage reduction', () => {
    dv("mmrAddProfileToTable('iron-man-tony-stark');showTab('dice');");
    const g = f => ddoc.getElementById('sd-' + f);
    g('skill').value = 'attack:mmr:melee';
    dv("rollerPick('sd')");
    const opt = [...g('tnpick').options].find(o => /^npc:/.test(o.value));
    if (!opt) return 'no Narrator character offered as a target';
    g('tnpick').value = opt.value;
    dv("mmrDiceTnPick('sd')");
    const want = dv("(function(){var p=mmrProfile('iron-man-tony-stark');return [p.abilities.melee.def,Math.abs(p.healthDR||0),p.name]})()");
    const read = dv("mmrDiceReadForm('sd')");
    return (read.tn === want[0] && read.dr === want[1] && read.vsName === want[2] && want[1] > 0) || JSON.stringify({ read, want });
  });
  check('[d616] pressing ROLL on the Dice tab rolls what the form says, and typing a number drops the picked target', () => {
    dv("mmrDiceFix([4,6,2])");
    [...ddoc.querySelectorAll('#dice-content button')].find(b => /ROLL/.test(b.textContent)).click();
    const d = dv('JSON.parse(JSON.stringify(S.dice))');
    const g = f => ddoc.getElementById('sd-' + f);
    g('tn').value = '12'; dv("mmrDiceTnTyped('sd')");
    const text = ddoc.getElementById('sd-result').textContent;
    return (d.label === 'Close attack (Melee)' && d.vsName && d.dmg && d.dmg.x === d.dmg.mult - d.dr && g('tnpick').value === '' && /Health damage/.test(text))
      || JSON.stringify({ d, text: text.slice(0, 200) });
  });
  check('[d616] a worn suit rolls the suit\'s numbers, and its powers leave the list when it comes off', () => {
    const r = dv("(function(){mmrPlayProfile('iron-man-tony-stark');var c=S.char,names=function(){return rollEntries().filter(function(e){return e.group==='Powers'}).map(function(e){return e.name})};"
      + "var worn=names(),m1=rollFind(mmrRollRef('check','melee')).value,lo=c.activeLoadout;mmrLoadoutActivate('base');"
      + "var bare=names(),m0=rollFind(mmrRollRef('check','melee')).value;mmrLoadoutActivate(lo);"
      + "return {worn:worn.indexOf('Elemental Burst')>=0,bare:bare.indexOf('Elemental Burst')>=0,m1:m1,m0:m0,"
      + "e1:mmrEffective(c).abilities.melee.check,lo:lo};})()");
    return (r.worn === true && r.bare === false && r.m1 === r.e1 && r.lo && r.lo !== 'base') || JSON.stringify(r);
  });
  check('[d616] "Log this roll" writes one entry, once', () => {
    const r = dv("(function(){var n=S.notes.length;mmrDiceFix([3,1,2]);sysRollSkill(mmrRollRef('check','logic'),{extra:{tn:10}});mmrRollLog();mmrRollLog();"
      + "var e=S.notes[S.notes.length-1];return [S.notes.length-n,e.type,e.title,e.body,S.dice.logged];})()");
    return (r[0] === 1 && r[1] === 'supplemental' && /Logic check: \d+ — Fantastic success/.test(r[2]) && /3 M 2 = 11/.test(r[3]) && r[4] === true) || JSON.stringify(r);
  });
  check('[d616] in a solo Issue an ultimate Fantastic success offers a Momentum mark, once (Solo Rules p. 17)', () => {
    const r = dv("(function(){S.notes.push({type:'issue_break',title:'Solo',mode:'solo',gaugeSize:7});var bi=logLastBreak();"
      + "mmrDiceFix([6,1,6]);sysRollSkill(mmrRollRef('check','ego'),{extra:{tn:30}});var offered=/Momentum/.test(mmrRollResultHTML(S.dice));"
      + "mmrRollMomentum();mmrRollMomentum();var g=logGauge(bi);"
      + "mmrDiceFix([3,1,2]);sysRollSkill(mmrRollRef('check','ego'));var not=/mmrRollMomentum/.test(mmrRollResultHTML(S.dice));mmrDiceFix([]);"
      + "return [offered,g.m,g.p,not];})()");
    return (r[0] === true && r[1] === 1 && r[2] === 0 && r[3] === false) || JSON.stringify(r);
  });
  // ── weapons, and what is left of Health and Focus ──────────────────────────
  dv("mmrPlayProfile('spider-man-miles-morales');showTab('hero');");
  check('[weapons] a weapon\'s bonus does not stack with the sheet\'s: the larger counts (p. 34)', () => {
    // Miles is Rank 3 and prints Melee ×4 (Mighty 1). A club's +1 changes nothing; a sword's +2 makes ×5.
    const r = dv("(function(){var e=rollFind(mmrRollRef('attack','melee')),f=function(n){var w=mmrWeaponFind('melee',n);return w?mmrWeaponMult(w,e.dmg.mult):null};"
      + "var g=mmrWeaponFind('agility','Frag Grenade');return [e.dmg.mult,f('Club'),f('Sword'),g&&g.bonus.own,g&&mmrWeaponMult(g,9),mmrWeaponFind('melee','Pistol'),mmrWeaponFind('agility','Sword'),"
      + "mmrWeaponsFor(mmrEffective(S.char),'agility').some(function(w){return /Missile|CIWS|Turret/.test(w.name)})];})()");
    return (r[0] === 4 && r[1] === 4 && r[2] === 5 && r[3] === true && r[4] === 2 && r[5] === null && r[6] === null && r[7] === false) || JSON.stringify(r);
  });
  check('[weapons] an attack rolled with a weapon uses its multiplier and says so', () => {
    const e = dv("rollFind(mmrRollRef('attack','melee'))");
    const d = roll([4, 6, 2], { entry: e, tn: 10, weapon: 'Sword', dr: 1 });
    const text = dv("mmrRollDamageText(" + JSON.stringify(d) + ")");
    const none = roll([4, 6, 2], { entry: e, tn: 10, weapon: 'No Such Thing' });
    return (d.dmg.mult === 5 && d.dmg.printed === 4 && d.dmg.amount === 6 * 4 + 3 && /with Sword \(\+2\)/.test(text) && none.dmg.mult === 4 && !none.dmg.weapon)
      || JSON.stringify({ d: d.dmg, text, none: none.dmg });
  });
  check('[weapons] the roller offers a weapon on an attack and on nothing else', () => {
    dv("showTab('dice')");
    const g = f => ddoc.getElementById('sd-' + f);
    g('skill').value = 'attack:mmr:agility'; dv("rollerPick('sd')");
    const shown = g('wpnrow').style.display !== 'none', opts = [...g('wpn').options].map(o => o.value);
    g('wpn').value = 'Pistol';
    const read = dv("mmrDiceReadForm('sd')");
    g('skill').value = 'check:mmr:agility'; dv("rollerPick('sd')");
    const hidden = g('wpnrow').style.display === 'none', gone = dv("mmrDiceReadForm('sd').weapon===undefined");
    return (shown && opts.indexOf('Pistol') > 0 && opts.indexOf('Sword') < 0 && read.weapon === 'Pistol' && hidden && gone)
      || JSON.stringify({ shown, opts: opts.slice(0, 6), read, hidden, gone });
  });
  check('[weapons] a hero\'s own iconic weapon is listed first, and preselected only when it beats the printed multiplier', () => {
    const r = dv("(function(){var out=[];MMR_PROFILES.forEach(function(p){if(out.length>=40||p.rankX)return;"
      + "['melee','agility'].forEach(function(a){var ws=mmrWeaponsFor(p,a).filter(function(w){return w.group==='Yours'});"
      + "if(ws.length)out.push([p.id,a,ws[0].name,ws[0].text]);});});return out;})()");
    if (r.length < 10) return 'only ' + r.length + ' profiles carry a weapon of their own: ' + JSON.stringify(r);
    const own = dv("(function(){mmrPlayProfile(" + JSON.stringify(r[0][0]) + ");var e=rollFind(mmrRollRef('attack'," + JSON.stringify(r[0][1]) + ")),l=mmrWeaponsFor(mmrEffective(S.char),e.abil),d=mmrWeaponDefault(e);"
      + "var best=0;l.forEach(function(w){if(w.group==='Yours'&&!w.bonus.own)best=Math.max(best,mmrWeaponMult(w,e.dmg.mult))});"
      + "return [l[0].group,d,best,e.dmg.mult];})()");
    const consistent = own[1] ? own[2] > own[3] : own[2] <= own[3];
    return (own[0] === 'Yours' && consistent) || JSON.stringify({ sample: r.slice(0, 4), own });
  });
  dv("mmrPlayProfile('spider-man-miles-morales');showTab('hero');");
  check('[pools] Health and Focus are tracked beside the sheet, and the sheet itself is not touched', () => {
    const r = dv("(function(){var c=S.char,h0=mmrPoolNow(c,'health');mmrPoolAdd('health',-53);mmrPoolAdd('focus',-5);"
      + "return [h0,mmrPoolNow(c,'health'),c.blocks.pools.health,mmrPoolNow(c,'focus'),c.sheet.health,c.sheet.focus,mmrProfile('spider-man-miles-morales').health];})()");
    return r.join() === '90,37,37,55,90,60,90' || JSON.stringify(r);
  });
  check('[pools] the number repaints in place: the sheet is not redrawn under a roll or a half-typed amount', () => {
    const box = ddoc.querySelector('#hero-sheet [data-mmr-pool="health"]');
    if (!box) return 'no Health tracker on the hero sheet';
    const amt = ddoc.getElementById('mmr-amt-focus');
    amt.value = '7';
    dv("mmrPoolAdd('health',-7)");
    const same = ddoc.querySelector('#hero-sheet [data-mmr-pool="health"]') === box;
    return (same && box.textContent === '30' && ddoc.getElementById('mmr-amt-focus') === amt && amt.value === '7') || JSON.stringify({ same, text: box.textContent, amt: amt.value });
  });
  check('[pools] the amount box and its two buttons: typed amount, empty is 1, and it clears itself', () => {
    const amt = ddoc.getElementById('mmr-amt-health');
    const btn = t => [...amt.parentNode.querySelectorAll('button')].find(b => b.textContent.indexOf(t) >= 0);
    amt.value = '12'; btn('Lose').click();
    const a = dv("mmrPoolNow(S.char,'health')"), cleared = amt.value === '';
    btn('Gain').click();
    const b = dv("mmrPoolNow(S.char,'health')");
    ddoc.getElementById('mmr-amt-focus').value = '';
    return (a === 18 && cleared && b === 19) || JSON.stringify({ a, cleared, b });
  });
  check('[pools] the maximum is a ceiling, full is stored as nothing, and there is no floor (p. 34)', () => {
    const r = dv("(function(){var c=S.char,o=[];mmrPoolAdd('health',500);o.push(mmrPoolNow(c,'health'),'health' in c.blocks.pools);"
      + "mmrPoolAdd('health',-90);o.push(mmrPoolNow(c,'health'),mmrPoolStatus('health',mmrPoolNow(c,'health'),90));"
      + "mmrPoolAdd('health',-90);o.push(mmrPoolNow(c,'health'),mmrPoolStatus('health',mmrPoolNow(c,'health'),90));"
      + "mmrPoolReset('focus');mmrPoolAdd('focus',-60);o.push(mmrPoolStatus('focus',mmrPoolNow(c,'focus'),60).split(':')[0]);"
      + "mmrPoolAdd('focus',-60);o.push(mmrPoolStatus('focus',mmrPoolNow(c,'focus'),60));mmrPoolReset('health');mmrPoolReset('focus');"
      + "o.push(JSON.stringify(c.blocks.pools));return o;})()");
    return r.join('|') === '90|false|0|Unconscious|-90|Killed|Demoralized|Shattered|{}' || JSON.stringify(r);
  });
  check('[pools] the state shows on the tracker in the book\'s word', () => {
    dv("mmrPoolAdd('focus',-60)");
    const st = ddoc.querySelector('#hero-sheet [data-mmr-status="focus"]').textContent;
    dv("mmrPoolReset('focus')");
    const clear = ddoc.querySelector('#hero-sheet [data-mmr-status="focus"]').textContent;
    return (/^Demoralized/.test(st) && clear === '') || JSON.stringify({ st, clear });
  });
  check('[pools] a successful recovery can be added to the pool, once, and not past the maximum', () => {
    const r = dv("(function(){var c=S.char;mmrKarmaReset();mmrPoolAdd('health',-50);mmrDiceFix([2,1,5]);sysRollSkill(mmrRollRef('recover','health'));"
      + "var offered=/mmrRollRecover/.test(mmrRollResultHTML(S.dice));mmrRollRecover();mmrRollRecover();var a=mmrPoolNow(c,'health');"
      + "mmrDiceFix([2,1,5]);sysRollSkill(mmrRollRef('recover','health'));mmrRollRecover();var b=mmrPoolNow(c,'health');"
      + "mmrDiceFix([1,2,1]);sysRollSkill(mmrRollRef('recover','focus'));var failed=/mmrRollRecover/.test(mmrRollResultHTML(S.dice));mmrDiceFix([]);mmrKarmaReset();"
      + "return [offered,a,b,S.dice.success,failed];})()");
    return (r[0] === true && r[1] === 82 && r[2] === 90 && r[3] === false && r[4] === false) || JSON.stringify(r);
  });
  check('[pools] a power\'s Focus cost is read off its rule and can be paid from the roll, once', () => {
    const parse = dv("[mmrFocusCost('5 Focus'),mmrFocusCost('10 or more Focus'),mmrFocusCost('5Focus per turn'),mmrFocusCost('Varies'),mmrFocusCost(undefined)].map(function(c){return c?c.n:null})");
    const r = dv("(function(){var c=S.char;mmrPoolReset('focus');S.dice=Object.assign(mmrResolve({entry:{kind:'power',name:'X',value:0,cost:{n:15,text:'15 Focus'}}}),{systemId:SYS.id});"
      + "var offered=/Spend 15 Focus/.test(mmrRollResultHTML(S.dice));mmrRollPay();mmrRollPay();var f=mmrPoolNow(c,'focus');mmrPoolReset('focus');"
      + "var withCost=0;MMR_PROFILES.slice(0,60).forEach(function(p){if(p.rankX)return;mmrRollEntries({sheet:JSON.parse(JSON.stringify(p)),suitSplit:true}).forEach(function(e){if(e.cost)withCost++})});"
      + "return [offered,f,withCost];})()");
    return (parse.join() === '5,10,5,,' && r[0] === true && r[1] === 45 && r[2] > 10) || JSON.stringify({ parse, r });
  });
  check('[pools] what you are down carries into a suit with a different maximum, and editing shows no tracker', () => {
    const r = dv("(function(){mmrPlayProfile('iron-man-tony-stark');var c=S.char,lo=c.activeLoadout,inMax=mmrPoolMax(c,'health');mmrPoolAdd('health',-35);"
      + "mmrLoadoutActivate('base');var outMax=mmrPoolMax(c,'health'),out=mmrPoolNow(c,'health');mmrLoadoutActivate(lo);var back=mmrPoolNow(c,'health');"
      + "return [inMax,outMax,out,back];})()");
    dv("sysToggleEdit()");
    const editing = ddoc.querySelectorAll('#hero-sheet [data-mmr-pool]').length;
    dv("sysToggleEdit()");
    const reading = ddoc.querySelectorAll('#hero-sheet [data-mmr-pool]').length;
    dv("_npcTab='official';showTab('npcs')");
    const official = ddoc.querySelectorAll('#page-npcs [data-mmr-pool], #page-npcs .mmr-pool-ctl, #page-npcs .mmr-die').length;
    dv("showTab('hero')");
    const down = r[1] - r[2];
    return (r[0] !== r[1] ? (down === 35 || r[2] === r[1] - 35) : true) && r[3] === r[0] - 35 && editing === 0 && reading === 2 && official === 0
      || JSON.stringify({ r, editing, reading, official });
  });

  // What the rules review found: each of these was read wrongly off the power's text.
  const pr = name => dv("(function(){var p=mmrPowerRoll(MMR_POWER_RULES[" + JSON.stringify(name) + "].effect);return p?JSON.stringify(p):'null'})()");
  const prj = name => JSON.parse(pr(name));
  check('[rules] a power deals the damage its text says: half, regular, double, triple, or none without an M', () => {
    const want = { 'Whirling Frenzy': [0.5, 1], 'Dazzle': [0, 1], 'Headshot': [2, 3], 'Sniping': [1, 3], 'Leg Sweep': [1, 1],
      'Clobber': [1, 2], 'Venom Burst': [0, 0.5], 'Elemental Prison': [0, 1], 'Molecular Destabilization': [1, 2], 'Covering Fire': [1, 2] };
    const bad = Object.keys(want).filter(k => { const p = prj(k); return !p || !p.damage || p.s !== want[k][0] || p.f !== want[k][1]; });
    return bad.length === 0 || bad.map(k => k + ' ' + pr(k)).join(' | ');
  });
  check('[rules] damage reduction named in a power is not damage dealt, and a check that hurts nobody is not an attack', () => {
    const hex = prj('Protection Hex'), tp = prj('Teleport Other'), mind = prj('Mind Reading');
    return (!hex.damage && !hex.attack && !tp.damage && !tp.attack && tp.vs === 'vigilance' && mind && !mind.attack) || JSON.stringify({ hex, tp, mind });
  });
  check('[rules] which pool is hurt, whose reduction applies, and when it is ignored', () => {
    const cf = prj('Covering Fire'), dp = prj('Disrupt Person'), md = prj('Molecular Destabilization'), jy = prj('Jinx You');
    return (cf.pool === 'focus' && cf.drPool === 'health' && dp.noDR === 'always' && md.noDR === 'fantastic' && jy.vs === 'melee' && jy.pool === 'health')
      || JSON.stringify({ cf, dp, md, jy });
  });
  check('[rules] a stated target number is read, a roll to beat is not a defense, and somebody else\'s check is not offered', () => {
    const cure = prj('Cure-All'), blink = prj('Blink Defense'), cb = prj('Catch Bullets');
    const off = dv("(function(){var n=0;MMR_PROFILES.forEach(function(p){if(p.rankX)return;mmrRollEntries({sheet:JSON.parse(JSON.stringify(p)),suitSplit:true}).forEach(function(e){if(e.kind==='power'&&MMR_NO_ROLL[e.name])n++})});return n})()");
    return (cure.tn === 12 && blink.vs === '' && cb.vs === '' && off === 0) || JSON.stringify({ cure, blink, cb, off });
  });
  check('[rules] Focus cannot be spent below 1, and weapons that deal no damage are not offered as a multiplier', () => {
    const r = dv("(function(){var c=S.char;mmrPoolReset('focus');var max=mmrPoolMax(c,'focus');mmrPoolAdd('focus',-(max-10));"
      + "S.dice=Object.assign(mmrResolve({entry:{kind:'power',name:'X',value:0,cost:{n:15,text:'15 Focus'}}}),{systemId:SYS.id});mmrRollPay();var f=mmrPoolNow(c,'focus');mmrPoolReset('focus');"
      + "var ws=mmrWeaponsFor(mmrEffective(c),'agility').concat(mmrWeaponsFor(mmrEffective(c),'melee')).map(function(w){return w.name});"
      + "return [f,ws.filter(function(n){return MMR_NO_DAMAGE_GEAR[n.replace(/ \\(thrown\\)$/,'')]}).length,ws.length];})()");
    return (r[0] === 10 && r[1] === 0 && r[2] > 5) || JSON.stringify(r);
  });
  // What the code review found.
  check('[review] a form drawn with a power loaded has the edge picking it sets, on every surface', () => {
    const r = dv("(function(){mmrPlayProfile('abomination-emil-blonsky');showTab('hero');"
      + "var e=mmrRollEntries(S.char).filter(function(x){return x.kind==='power'&&x.adv===1})[0];rollPopOpen(e.ref,null);"
      + "var a=document.getElementById('sp-adv').value;popClose();showTab('dice');var b=document.getElementById('sd-adv').value;"
      + "showTab('hero');var c=document.getElementById('sm-adv').value;return [a,b,c];})()");
    return r.join() === '1,1,1' || JSON.stringify(r);
  });
  check('[review] a roll in the popover is not lost when the popover closes: it goes to the sheet\'s sticky answer', () => {
    const r = dv("(function(){showTab('hero');clearRollToast();rollPopOpen(mmrRollRef('check','melee'),null);mmrDiceFix([2,3,2]);"
      + "document.getElementById('sp-adv').value='1';sysDoRollFrom('sp');popClose();"
      + "var t=document.getElementById('quick-roll-toast');var live=t.querySelectorAll('button.mmr-d').length;"
      + "sysToggleEdit();var kept=document.getElementById('quick-roll-toast').querySelectorAll('button.mmr-d').length;sysToggleEdit();"
      + "return [live,kept,S.dice.edges];})()");
    return r.join() === '3,3,1' || JSON.stringify(r);
  });
  check('[review] a card left showing an older roll is redrawn as the live one, so its buttons act on what it shows', () => {
    const r = dv("(function(){showTab('hero');mmrDiceFix([5,5,5]);sysRollSkill(mmrRollRef('check','logic'));"
      + "rollPopOpen(mmrRollRef('check','logic'),null);mmrDiceFix([4,4,4]);sysDoRollFrom('sp');"
      + "var t=document.getElementById('quick-roll-toast').querySelector('.mmr-roll-total');var s=document.getElementById('sp-result').querySelector('.mmr-roll-total');"
      + "var out=[t?t.textContent:'',s?s.textContent:'',String(S.dice.total)];popClose();clearRollToast();return out;})()");
    return (r[0] === r[2] && r[1] === r[2]) || JSON.stringify(r);
  });
  check('[review] a logged roll that is rerolled rewrites its log entry instead of leaving the old total', () => {
    const r = dv("(function(){mmrPlayProfile('spider-man-miles-morales');mmrKarmaReset();var n0=S.notes.length;mmrDiceFix([2,3,2]);sysRollSkill(mmrRollRef('check','melee'),{extra:{tn:30}});"
      + "var t0=S.dice.total;mmrRollLog();mmrKarmaEdge();mmrDiceFix([6]);mmrEdgeReroll(0);mmrDiceFix([]);var last=S.notes[S.notes.length-1];"
      + "var out=[S.notes.length-n0,S.dice.total-t0,last.title.indexOf(': '+S.dice.total+' ')>0,S.dice.logged];S.notes.length=n0;mmrKarmaReset();return out;})()");
    return (r[0] === 1 && r[1] === 4 && r[2] === true && r[3] === true) || JSON.stringify(r);
  });
  check('[review] a pool amount that is not a whole number is refused, not read as another number', () => {
    const r = dv("(function(){showTab('hero');mmrPoolReset('health');var max=mmrPoolMax(S.char,'health'),el=document.getElementById('mmr-amt-health');"
      + "var out=['2.5','-5','1e3','abc'].map(function(v){el.value=v;mmrPoolApply('health',-1);return mmrPoolNow(S.char,'health')===max});"
      + "el.value='7';mmrPoolApply('health',-1);out.push(max-mmrPoolNow(S.char,'health'));mmrPoolReset('health');return out;})()");
    return r.join() === 'true,true,true,true,7' || JSON.stringify(r);
  });
  check('[review] a roster row typed with signed scores is still a target, and the picked target keeps its own name', () => {
    const r = dv("(function(){var d=mmrNpcDefense({abilities:'Agility +3 (Defense 13, Check +3)'},'agility'),m=mmrNpcDefense({abilities:'Melee -1 (Defense 9, Check -1)'},'melee');"
      + "var n0=S.npcs.length;S.npcs.push({name:'Row A',abilities:'Melee 2 (Defense 12, Check +2)'},{name:'Row B',abilities:'Melee 4 (Defense 14, Check +4)'});"
      + "showTab('hero');rollPopOpen(mmrRollRef('attack','melee'),null);var sel=document.getElementById('sp-tnpick');"
      + "var o=[].slice.call(sel.options).filter(function(x){return x.dataset.n==='Row A'})[0];sel.value=o.value;mmrDiceTnPick('sp');"
      + "S.npcs.splice(n0,1);var f=mmrDiceReadForm('sp');popClose();S.npcs.length=n0;return [d,m,f.tn,f.vsName];})()");
    return r.join() === '13,9,12,Row A' || JSON.stringify(r);
  });
  check('[bar] tapping an ability loads its check against Challenging for your Rank, and lists what rolls on it', () => {
    const r = dv("(function(){mmrPlayProfile('spider-man-miles-morales');showTab('dice');var rank=mmrEffective(S.char).rank;"
      + "var b=[].slice.call(document.querySelectorAll('#sd-abar .mmr-abtn'));var m=b.filter(function(x){return x.dataset.a==='melee'})[0];m.click();"
      + "var chips=[].slice.call(document.querySelectorAll('#sd-achips .mmr-achip')).map(function(c){return c.textContent});"
      + "var on=[].slice.call(document.querySelectorAll('#sd-achips .mmr-achip.is-on')).map(function(c){return c.dataset.r});"
      + "return [b.length,document.getElementById('sd-skill').value===mmrRollRef('check','melee'),Number(document.getElementById('sd-tn').value)===10+rank,"
      + "document.getElementById('sd-tnpick').value==='rank:'+rank,m.classList.contains('is-on'),document.contains(m),on.join()===mmrRollRef('check','melee'),chips.join('|')];})()");
    return (r.slice(0, 7).join() === '6,true,true,true,true,true,true' && /^Check [+-]?\d+\|Attack [+-]?\d+ · ×\d+\|.*Spider-Strike/.test(r[7])) || JSON.stringify(r);
  });
  check('[bar] a chip loads that roll: the attack brings its weapon row and no guessed target number', () => {
    const r = dv("(function(){showTab('dice');var c=[].slice.call(document.querySelectorAll('#sd-achips .mmr-achip')).filter(function(x){return x.dataset.r===mmrRollRef('attack','melee')})[0];c.click();"
      + "var out=[document.getElementById('sd-skill').value===mmrRollRef('attack','melee'),document.getElementById('sd-tn').value,document.getElementById('sd-wpnrow').style.display!=='none',"
      + "c.classList.contains('is-on'),document.contains(c)];"
      + "[].slice.call(document.querySelectorAll('#sd-abar .mmr-abtn')).filter(function(x){return x.dataset.a==='vigilance'})[0].click();"
      + "out.push([].slice.call(document.querySelectorAll('#sd-achips .mmr-achip')).map(function(c){return c.textContent}).join('|'));return out;})()");
    return (r.slice(0, 5).join() === 'true,,true,true,true' && /Check .*Initiative .*Recover Focus/.test(r[5])) || JSON.stringify(r);
  });
  check('[bar] an ability\'s heading on the sheet opens the roller on it, and picking from the list moves the bar', () => {
    const r = dv("(function(){showTab('hero');var h=[].slice.call(document.querySelectorAll('#hero-sheet .mmr-ab-go'));var e=h.filter(function(x){return x.dataset.r===mmrRollRef('check','ego')})[0];e.click();"
      + "var rank=mmrEffective(S.char).rank;var on=function(){return [].slice.call(document.querySelectorAll('#sp-abar .mmr-abtn.is-on')).map(function(x){return x.dataset.a}).join()};"
      + "var a=on(),tn=Number(document.getElementById('sp-tn').value);var s=document.getElementById('sp-skill');s.value=mmrRollRef('check','logic');rollerPick('sp');var b=on();"
      + "sysToggleEdit();var ed=document.querySelectorAll('#hero-sheet .mmr-ab-go').length;sysToggleEdit();popClose();return [h.length,a,tn===10+rank,b,ed];})()");
    return r.join() === '6,ego,true,logic,0' || JSON.stringify(r);
  });
  check('[d616] the Dice tab no longer says the roller is still to come', () => {
    dv("showTab('dice')");
    const t = ddoc.getElementById('dice-content').textContent;
    return (!/still to come|does not declare/.test(t) && /Edge or trouble/.test(t) && /Target number/.test(t)) || t.slice(0, 200);
  });

  console.log('\nPASS ' + ok.length);
  if (fails.length) {
    console.log('FAIL ' + fails.length);
    fails.forEach(f => console.log('  x ' + f));
    process.exit(1);
  }
  console.log('All Marvel Multiverse checks passed.');
})().catch(e => {
  console.log('\nPASS ' + ok.length);
  if (fails.length) { console.log('FAIL ' + fails.length); fails.forEach(f => console.log('  x ' + f)); }
  console.log('HARNESS ERROR after ' + (ok.length + fails.length) + ' checks: ' + e.stack);
  process.exit(1);
});
