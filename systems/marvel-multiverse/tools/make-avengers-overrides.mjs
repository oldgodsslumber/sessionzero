// One-shot: writes tools/profile-overrides-avengers.json. Every entry was read off the page
// (Avengers Expansion, keyed by PDF page = printed page + 1). The book is a text PDF, so its
// numbers come through exact: most entries confirm that the page really prints what the
// rules would not predict. Kept as a script so the reason for each sits beside it.
import fs from 'node:fs';
const o = {
  // 3-D Man: a name that starts with a digit is not title-cased by the builder.
  167: { name: '3-D Man' },
  // J2: a two-character name the title reader passes over. His Big trait prints "J@ form
  // only", the 2 typed with shift held; powerFix-style mending for a trait is a label fix.
  210: { name: 'J2', labelFix: { 'Big (Reach 2; J@ form only)': 'Big (Reach 2; J2 form only)' } },
  // Quake and Wasp: "Base: Mobile" is set in the 10pt heading style on these two pages, so
  // it read as capitals and ran on into Teams.
  225: { bio: { Teams: 'Avengers, S.H.I.E.L.D.', Base: 'Mobile' } },
  249: { bio: { Teams: 'Avengers, Champions, G.I.R.L.', Base: 'Mobile' } },
  // Hulkling: the page prints Run 12 (and Flight 24) for Agility 5; kept as printed.
  205: { confirmed: ['run 12, rules say 6'] },
  // Shroud: the page prints a Note under BASIC, and its second line, "Elemental Control
  // (Energy)", reads as a set heading. The note is the character's, not a power.
  232: {
    notes: ['Shroud draws his Elemental Control (Energy) powers from the Darkforce dimension, so his blasts and bursts appear dark in color.'],
    powerFix: { 'powers from the Darkforce dimension, so his blasts and bursts appear dark in color.': '' },
  },
  // Sif: the page prints Ego 4 with a +1 check; kept as printed.
  233: { confirmed: ['ego check 1 below score 4'] },
  // Starfox: the page prints Vigilance 5 with a +4 check; kept as printed.
  235: { confirmed: ['vigilance check 4 below score 5'] },
  // Terminus: Unusual Size (Gigantic) sets his speeds (Run 100, Climb, Swim and Jump 50).
  240: { confirmed: ['run 100, rules say 5'] },
};
const out = '{\n' + Object.keys(o).map(k => `  "${k}": ${JSON.stringify(o[k])}`).join(',\n') + '\n}\n';
fs.writeFileSync(new URL('./profile-overrides-avengers.json', import.meta.url), out);
console.log(Object.keys(o).length, 'overrides written');
