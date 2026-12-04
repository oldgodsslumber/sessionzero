// One-shot: writes tools/profile-overrides-xmen.json. Every entry was read off the page image
// (X-Men Expansion, keyed by PDF page = printed page + 1). Kept as a script so the reason for
// each correction sits beside it; JSON cannot carry comments.
import fs from 'node:fs';
// Cable's powers in full, as his page prints them: the parser cannot place the last five.
const cablePowers = [
  ['BASIC', ['Accuracy 2', 'Brilliance 2', 'Inspiration', 'Mighty 1', 'Sturdy 1', 'Uncanny 2']],
  ['ELEMENTAL CONTROL (ENERGY)', ['Elemental Burst']],
  ['TACTICS', ['Change of Plans', 'Combat Support', 'Keep Moving']],
  ['TELEKINESIS', ['Telekinetic Attack', 'Telekinetic Manipulation']],
  ['TELEPATHY', ['Astral Form', 'Cloak', 'Cloak Group', 'Command', 'Machine Telepathy', 'Mental Shelter',
    'Mind Reading', 'Mirage', 'Telepathic Blast', 'Telepathic Link', 'Telepathic Network']],
  ['TELEPORTATION', ['Blink', 'Teleport 2', 'Teleport Object', 'Teleport Together', 'Teleportal']],
].flatMap(([set, names]) => names.map(name => ({ set, name })));
const o = {
  // Real names the scan mangled (lost quote marks, glued words), read off the page.
  183: { bio: { 'Real Name': 'Selene Gallio' } },                              // Black Priestess: scan read "RReal Name"
  186: { bio: { 'Real Name': 'Frederick J. "Fred" Dukes' } },                  // Blob
  214: { bio: { 'Real Name': 'Quintavius Quirinius "Quentin" Quire' } },       // Kid Omega
  230: { bio: { 'Real Name': 'Talia Josephine "T.J." Wagner' } },              // Nocturne
  254: { bio: { 'Real Name': 'James "Jimmy" Proudstar' } },                    // Warpath
  // Cable: Vigilance box misread. His third column's last five powers are the Teleportation
  // list his Graymalkin note introduces, under no heading of their own.
  188: { abilities: { vigilance: { score: 4 } }, powers: cablePowers,
    formNote: 'The Graymalkin II is a city-sized starship that grants Cable a range of Teleportation powers, which he refers to as "bodysliding." As long as he remains in contact with his ship, he can access the following Teleportation powers: Blink, Teleport 2, Teleport Object, Teleport Together, Teleportal.' },
  196: { abilities: { ego: { score: 7 } }, bio: { 'Real Name': 'Alison "Ali" Blaire' }, confirmed: ['ego score box 1, page pass 7'] }, // Dazzler: box read 1, page pass right
  198: { abilities: { vigilance: { score: 4 } } },                            // Domino
  // Fantomex: the book prints "+" with no number in the Logic check box and leaves the Logic
  // damage ability blank. Filled with the rules' values (score 1).
  205: { abilities: { logic: { check: 1 } }, damage: { logic: { ability: 1 } } },
  215: { confirmed: ['melee multiplier 5, rank+tier says 4'] },               // Lady Deathstrike: adamantium nails +1
  216: { confirmed: ['run 1, rules say 5'] },                                 // Lockheed: Unusual Size (little)
  218: { name: 'M', abilities: { vigilance: { score: 4 } }, confirmed: ['melee multiplier 5, rank+tier says 6'] }, // x5/6: M form Mighty 1, Penance Mighty 2;                 // one-letter name defeats the title reader
  231: { karma: 4 },                                                          // Northstar: Karma box misread 2
  232: { abilities: { vigilance: { score: 4 } }, confirmed: ['melee multiplier 5, rank+tier says 4'] }, // Old Man Logan: adamantium claws +1
  233: { confirmed: ['logic multiplier 4, rank+tier says 5'] },               // Polaris: printed x4 despite Brilliance 1
  237: { confirmed: ['label? "Traits"'] },                                    // Rictor: the page prints a stray "Traits" bullet
  239: { karma: 4 },                                                          // Sasquatch
  241: { confirmed: ['melee multiplier 8, rank+tier says 4', 'run 100, rules say 5'] }, // Sentinel: Unusual Size (gigantic)
  242: { abilities: { logic: { score: 8 } } },                                // Shadow King
  243: { karma: 4 },                                                          // Shaman
  246: { confirmed: ['melee multiplier 4, rank+tier says 3'] },               // Siryn: printed x4 at Rank 3
  247: { karma: 4, damage: { ego: { ability: 4 } } },                         // Snowbird
  248: { abilities: { vigilance: { score: 4 } }, bio: { 'Real Name': 'Celeste, Esme, Irma, Phoebe and Sophie Cuckoo' } }, // the page's label is "Real Names"                            // Stepford Cuckoos
  249: { karma: 4, damage: { ego: { ability: 4 } } },                         // Sunfire
  253: { abilities: { ego: { score: 4 } } },                                  // Warlock: box read 5
};
const out = '{\n' + Object.keys(o).map(k => `  "${k}": ${JSON.stringify(o[k])}`).join(',\n') + '\n}\n';
fs.writeFileSync(new URL('./profile-overrides-xmen.json', import.meta.url), out);
console.log(Object.keys(o).length, 'overrides written');
