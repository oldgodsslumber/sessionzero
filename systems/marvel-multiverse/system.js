// systems/marvel-multiverse/system.js — the Marvel Multiverse pack manifest.
//
// So far: the official characters (roster.js). The rules, catalogues and sheet arrive
// in later milestones; PLAN.md §10 has the order, and §3A has what the rulebook settled.

registerSystem({
  id: 'marvel-multiverse',
  name: 'Marvel Multiverse',

  defaultTheme: 'multiverse',

  // The nav is a fixed row of buttons, so these are the SHORT words.
  nav: {
    hero: 'Hero', npcs: 'Cast', notes: 'Log', wiki: 'Codex',
  },

  // The characters are what works so far, so a table with nobody in play opens on them.
  landing: (ch) => ((ch && (ch.profile || sysCharName(ch))) ? '' : 'npcs'),

  copy: {
    map:      { title: 'Location Map' },
    conflict: { hint: 'Turn order and zones. Roll initiative and attacks from your sheet or the Dice tab.' },
    // The icon library is the same for every game; only the suggested words
    // need to belong to this one, or a Location asks you to search for potions.
    icons:    { examples: 'city, lightning, shield, mask' },
  },

  lexicon: {
    universe: 'Universe',     universes: 'Universes',
    hero: 'Hero',             heroes: 'Heroes',
    roster: 'Narrator Characters',
    npc: 'Narrator Character', npcs: 'Narrator Characters',
    team: 'Team',             region: 'Location',   regions: 'Locations',
    logBreak: 'Issue',        log: 'Issue Log',     wiki: 'Codex',
    gm: 'Narrator',           sheet: 'Hero Sheet',
    registerWorld: 'Name Your Marvel Universe',
    universeHint: 'e.g. Earth-616, Friday Night Heroes',
    worldNext: 'Name it once, then pick from the ' + MMR_PROFILES.length + ' official characters.',
  },

  // Solo Rules: a new Issue asks whether it is solo or a group's, and a solo one keeps the
  // Climax Gauge (pp. 17-18): Momentum fills from the left, Pressure from the right, seven
  // boxes (nine or eleven for a longer issue, or none for a quiet one). core/log.js.
  soloIssues: { book: 'Solo Rules', gaugePage: 17, alertPage: 6 },

  // The tab opens on the cast: the characters this table is playing with, its own copies,
  // which sync through Firebase, on one page under Heroes, Villains and Others. Everybody
  // the books print is behind its Add button (the `official` kind, which has no tab).
  npc: {
    label: 'Narrator Character',
    title: 'Narrator Characters',
    panelHint: 'The characters in play at your table.',
    kinds: () => [
      { id: 'cast', label: 'Cast', group: ['hero', 'villain', 'other'],
        add: { to: 'official', label: '+ Add a character' },
        empty: 'Nobody is in play yet. Add a character from the books, or make your own with the Edit switch.' },
      { id: 'official', label: 'Add a character from the books', render: mmrOfficialPanelHTML, hidden: true, parent: 'cast' },
      // The books' items, vehicles and starships: shelves beside the characters (shelf.js).
      { id: 'items', label: 'Items', render: mmrItemShelfHTML },
      { id: 'vehicles', label: 'Vehicles', render: mmrVehicleShelfHTML },
      { id: 'hero', label: 'Heroes', one: 'Hero', hidden: true, parent: 'cast' },
      { id: 'villain', label: 'Villains', one: 'Villain', hidden: true, parent: 'cast' },
      { id: 'other', label: 'Others', one: 'Other', hidden: true, parent: 'cast' },
    ],
    // A hero played from a profile shows that profile on the table's roster.
    fromHero: (ch) => mmrHeroRow(ch),
    // A row lists power and tag NAMES, because flat text is what syncs. This puts the
    // rules under them, looked up from the names the row itself carries.
    // A vehicle or starship added from its shelf names the book's row, and shows its block.
    bodyExtra: (n) => mmrNpcRulesHTML(n) + mmrRideRulesHTML(n),
    readout: (n) => (n ? [
      n.rank ? 'Rank ' + n.rank : '',
      n.health ? 'Health ' + n.health : '',
      n.focus ? 'Focus ' + n.focus : '',
      n.karma ? 'Karma ' + n.karma : '',
    ] : []),
    fields: () => [
      { key: 'name', label: 'Name', group: 'Identity', quick: true },
      // A Rank X being (Secret Wars) prints Other Names and Associates where others print a
      // real name and teams; empty on everyone else, so nothing shows for them.
      { key: 'otherNames', label: 'Other names', group: 'Identity' },
      { key: 'origin', label: 'Origin', group: 'Identity' },
      { key: 'occupation', label: 'Occupation', group: 'Identity' },
      { key: 'teams', label: 'Teams', group: 'Identity' },
      { key: 'associates', label: 'Associates', group: 'Identity' },
      { key: 'base', label: 'Base', group: 'Identity' },
      { key: 'rank', label: 'Rank', type: 'number', def: 1, group: 'Numbers', quick: true },
      { key: 'health', label: 'Health', type: 'number', def: 30, group: 'Numbers', quick: true },
      { key: 'healthDR', label: 'Health Damage Reduction', type: 'number', def: 0, group: 'Numbers' },
      { key: 'focus', label: 'Focus', type: 'number', def: 30, group: 'Numbers', quick: true },
      { key: 'focusDR', label: 'Focus Damage Reduction', type: 'number', def: 0, group: 'Numbers' },
      { key: 'karma', label: 'Karma', type: 'number', def: 0, group: 'Numbers' },
      { key: 'init', label: 'Initiative', group: 'Numbers' },
      { key: 'speed', label: 'Speed', group: 'Numbers' },
      { key: 'abilities', label: 'Abilities', rows: 3, long: true, group: 'Abilities' },
      { key: 'damage', label: 'Damage', rows: 2, long: true, group: 'Abilities' },
      { key: 'traits', label: 'Traits', rows: 2, long: true, group: 'Labels' },
      { key: 'tags', label: 'Tags', rows: 2, long: true, group: 'Labels' },
      // A starship's headquarters-style traits and tags (Secret Wars); empty on everyone else.
      { key: 'hqTraits', label: 'Starship traits', rows: 2, long: true, group: 'Labels' },
      { key: 'hqTags', label: 'Starship tags', rows: 2, long: true, group: 'Labels' },
      { key: 'powers', label: 'Powers', rows: 4, long: true, group: 'Powers' },
      { key: 'items', label: 'Iconic items & battle suits', rows: 3, long: true, group: 'Powers' },
      { key: 'limitations', label: 'Narrative limitations', rows: 2, long: true, group: 'Powers' },
      { key: 'narrativeItems', label: 'Narrative items', rows: 2, long: true, group: 'Powers' },
      { key: 'history', label: 'History', rows: 6, long: true, group: 'Story' },
      { key: 'personality', label: 'Personality', rows: 4, long: true, group: 'Story' },
      { key: 'behavior', label: 'Standard behavior', rows: 6, long: true, group: 'Story' },
      { key: 'notes', label: 'Notes', rows: 3, long: true, group: 'Notes' },
    ],
  },

  // d616 (dice.js). The shell's roller draws the form on all six surfaces; this names what
  // there is to roll, the fields a roll needs here, how three dice resolve, and the card.
  dice: {
    formula: 'd616',
    formulaNote: 'Two d6 and the Marvel die, plus the ability',
    advLabel: 'Edge or trouble',
    advOptions: MMR_ADV,
    entries: mmrRollEntries,
    formHead: mmrDiceFormHead,
    formExtra: mmrDiceFormExtra,
    readForm: mmrDiceReadForm,
    onPick: mmrDiceOnPick,
    resolve: mmrResolve,
    resultHTML: mmrRollResultHTML,
    // The sheet runs to many screens: the roller comes to the thing tapped at every
    // width, and the bar with its sticky answer sits above the sheet, not under it.
    popAlways: true,
    barFirst: true,
  },

  sheetExtra: mmrSheetExtra,
  // The printed sheet reads a pack's prose by stripping its tags, which turns a
  // character out of the book into one 2,000-word paragraph. A pack that can set
  // its own prose for paper says so here.
  sheetPrint: mmrSheetPrintHTML,
  sheetPrintRules: mmrSheetPrintRules,
  sheetPrintRulesLabel: 'Powers, traits & tags only',
  // A Marvel sheet is mostly rules text: it prints landscape unless the player says otherwise.
  sheetPrintLandscape: true,

  schema: {
    identity: ['name'],
    // At least one block is required: sysUsesBlocks() treats a pack with none as
    // Daring Comics and sends it to that game's creation screens, which crash here.
    blocks: [
      {
        id: 'abilities', type: 'traitGrid', label: 'Abilities', span: 'full',
        // A character the save OWNS (own.js, §5A) already prints its abilities in
        // the stat block from `sheetExtra`, with the trained Defense and Check
        // values beside each score and all three editable there. Those cannot be
        // derived from the score, so a second editable copy here could only
        // disagree with it. A hand-built character has no stat block yet, so the
        // grid is its only abilities and it stays until the wizard arrives.
        when: (ch) => !(ch && (ch.sheet || ch.profile)),
        // Set at creation, not by a finger landing on the sheet you read every
        // round. The Edit switch opens it.
        locked: true,
        traits: [
          { id: 'melee',      name: 'Melee' },
          { id: 'agility',    name: 'Agility' },
          { id: 'resilience', name: 'Resilience' },
          { id: 'vigilance',  name: 'Vigilance' },
          { id: 'ego',        name: 'Ego' },
          { id: 'logic',      name: 'Logic' },
        ],
      },
    ],
  },
});
