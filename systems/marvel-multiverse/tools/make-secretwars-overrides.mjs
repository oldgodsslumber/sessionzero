// One-shot: writes tools/profile-overrides-secretwars.json. Every entry was read off the page
// (Secret Wars Expansion, keyed by PDF page = printed page + 1). The book is a text PDF, so its
// numbers come through exact: most entries confirm that the page really prints what the
// rules would not predict. Kept as a script so the reason for each sits beside it.
import fs from 'node:fs';
const o = {
  // Baron Khonshu: the page prints Initiative +8 with Vigilance 7 and no edge; kept as printed.
  209: { confirmed: ['init 8, vigilance 7'] },
  // Builder: the page prints DNA Manipulation under its own NARRATIVE heading.
  212: { confirmed: ['power? "DNA Manipulation" [NARRATIVE]'] },
  // Major Victory: the page prints Health DR -3, which is Sturdy 1 plus his Shield 2 power.
  229: { confirmed: ['health DR -3, Sturdy 1'] },
  // Psycho-Man: the page prints Ego damage ability 3 beside an Ego of 4; kept as printed.
  239: { confirmed: ['ego damage ability 3, score 4'] },
  // Terrax and Victorious: the book's own Power Cosmic entry says "Power Set: None", and both
  // pages print it under BASIC.
  244: { confirmed: ['set? "Power Cosmic" under BASIC, catalogue says Cosmic'] },
  248: { confirmed: ['set? "Power Cosmic" under BASIC, catalogue says Cosmic'] },
  // Volcana: her tag prints "Alternate Forms (3) (fire, rock and ash)", plural, for her three
  // forms. Health DR prints "—/-1", and the slash is the only one on the page; the stat block
  // holds one number, so it keeps the fire form's (her first) and the note says the rest.
  249: {
    confirmed: ['label? "Alternate Forms (3) (fire, rock and ash)"', 'health DR 0, Sturdy 1'],
    healthDR: 0,
    formNote: "Numbers before a slash represent Volcana's fire form; numbers after a slash represent her rock and ash forms. The page prints Health Damage Reduction as —/-1: none in her fire form, -1 in her rock and ash forms (her Sturdy 1 is rock and ash forms only).",
  },
  // Zombie: Ego and Logic damage print a minus where the plus goes (Ego -1 and Logic -1), and
  // the text layer has only the 1. Powers prints "None".
  253: {
    damage: { ego: { ability: -1 }, logic: { ability: -1 } },
    confirmed: ['no powers read'],
  },
  // Galactus and God Emperor Doom list items that are not narrative items: the Taa II is
  // Galactus' ship, printed as a headquarters (p. 179), and Doom's Time Platform is an iconic
  // item (p. 168). Kept as printed; they show without a rule.
  222: { confirmed: ['narrative item? "Taa II"'] },
  224: { confirmed: ["narrative item? \"Doctor Doom's Time Platform (functions poorly on Battleworld)\""] },
};
const out = '{\n' + Object.keys(o).map(k => `  "${k}": ${JSON.stringify(o[k])}`).join(',\n') + '\n}\n';
fs.writeFileSync(new URL('./profile-overrides-secretwars.json', import.meta.url), out);
console.log(Object.keys(o).length, 'overrides written');
