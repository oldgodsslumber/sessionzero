// One-shot: writes tools/profile-overrides-spiderverse.json. Every entry was read off the page
// (Spider-Verse Expansion, keyed by PDF page = printed page + 1). The book is a text PDF, so its
// numbers come through exact: most entries confirm that the page really prints what the
// rules would not predict. Kept as a script so the reason for each sits beside it.
import fs from 'node:fs';
const B = 'BASIC';
const o = {
  // Chameleon: two tags run together in the scan of the list, and the page prints the second
  // in the singular; the tag is "Mental Health Conditions" (this book, p. 139).
  164: { tags: ['Black Market Access', 'Convict', 'Extreme Appearance (in true form)', 'Mental Health Conditions', 'Secret Identity', 'Streetwise', 'Villainous'] },
  // Madame Monstrosity: Unusual Size (Huge; reach 5) moves her melee multiplier and speed.
  186: { confirmed: ['melee multiplier 5, rank+tier says 3', 'run 25, rules say 5'] },
  // Queen Goblin: the "fk" ligature has no text of its own ("Kaf a"); prose-fixes.json mends
  // the History, this the header.
  196: { bio: { 'Real Name': 'Ashley Kafka' } },
  // Rek-Rap: Logic -1, so the page prints "x3 - 1" and the minus is the sign.
  198: { damage: { logic: { ability: -1 } } },
  // Silence: the Iconic Weapon's bracketed note runs on into the second column.
  208: { powers: [
    [B, 'Disguise'], [B, 'Environmental Protection'], [B, 'Healing Factor'], [B, 'Heightened Senses 1'],
    [B, 'Iconic Weapon', 'Hell-Mark [Grants Elemental Burst (Hellfire). Also allows Silence to create dimensional portals exclusively to and from Hell. She must still pay the regular Dimensional Portal power cost of 15 Focus.]'],
    [B, 'Mighty 1'], ['ELEMENTAL CONTROL (HELLFIRE)', 'Elemental Burst'], ['HEALING', 'Healing Hands'], ['HEALING', "Let's Go"],
    ['MELEE WEAPONS (SHARP)', 'Fast Attacks'], ['MELEE WEAPONS (SHARP)', 'Whirling Frenzy'],
    ...['Spider-Sense', 'Wallcrawling', 'Webcasting', 'Webgrabbing', 'Webslinging'].map(n => ['SPIDER-POWERS', n]),
  ].map(([set, name, note]) => (note ? { set, name, note } : { set, name })) },
  // Spider-Man (Earth-6160): the page prints a bare "Health" bullet under Secret Identity. No tag
  // has that name, so it is dropped, as Rictor's stray "Traits" bullet is in the X-Men book.
  220: { tags: ['Dependents: Richard and May Parker', 'Heroic', 'Secret Identity'] },
  // Symbiote Dragon: Unusual Size (Huge).
  241: { confirmed: ['melee multiplier 5, rank+tier says 4', 'run 30, rules say 6'] },
  // Venom: the page prints Health 60 and Focus 90; Resilience 3 and Vigilance 2 make it 90 and
  // 60, so the book has probably swapped them. Kept as printed, like the core's oddities.
  247: { confirmed: ['health 60, rules say 90', 'focus 90, rules say 60'] },
  // White Rabbit: the page misprints Fast Strikes as "Fast Stikes".
  252: { powerFix: { 'Defense Stance Fast Stikes': 'Defense Stance Fast Strikes' } },
};
const out = '{\n' + Object.keys(o).map(k => `  "${k}": ${JSON.stringify(o[k])}`).join(',\n') + '\n}\n';
fs.writeFileSync(new URL('./profile-overrides-spiderverse.json', import.meta.url), out);
console.log(Object.keys(o).length, 'overrides written');
