/**
 * Worlds whose region is not in dispute, used to test the region assignment.
 *
 * The plate's own boundaries are what the map is traced from, but "the traced
 * ring encloses this world" only proves the tracer is self-consistent. These are
 * the outside check: well-known worlds whose region every source agrees on. If
 * Coruscant does not come out Core, the boundaries are wrong no matter how
 * neatly they nest.
 */
export const CANON = {
  Coruscant: 'Core',
  Corellia: 'Core',
  Alderaan: 'Core',
  Kuat: 'Core',
  Duro: 'Core',
  Chandrila: 'Core',
  Byss: 'Deep Core',
  'Empress Teta': 'Deep Core',
  Tython: 'Deep Core',
  Naboo: 'Mid Rim Territories',
  Kashyyyk: 'Mid Rim Territories',
  Malastare: 'Mid Rim Territories',
  // The plate draws Bothan Space and Hutt Space as territories of their own.
  Bothawui: 'Bothan Space',
  'Nal Hutta': 'Hutt Space',
  Jakku: 'Inner Rim Territories',
  Cantonica: 'Corporate Sector',
  Exegol: 'Unknown Regions',
  Tatooine: 'Outer Rim Territories',
  Hoth: 'Outer Rim Territories',
  Dagobah: 'Outer Rim Territories',
  Ryloth: 'Outer Rim Territories',
  Geonosis: 'Outer Rim Territories',
  Mustafar: 'Outer Rim Territories',
  Bespin: 'Outer Rim Territories',
  Dathomir: 'Outer Rim Territories',
  Mandalore: 'Outer Rim Territories',
  Sullust: 'Outer Rim Territories',
  Utapau: 'Outer Rim Territories',
  Onderon: 'Inner Rim Territories',
  Rodia: 'Outer Rim Territories',
  Felucia: 'Outer Rim Territories',
  Ossus: 'Outer Rim Territories',
}

/**
 * Worlds where the sources genuinely disagree, kept out of the hard check.
 *
 * These are listed rather than quietly deleted, because the point of CANON is
 * to catch the DATA being wrong, and dropping an entry the moment it fails
 * would defeat it. An entry only belongs here once it has been traced back to
 * the sources and the disagreement turns out to be theirs, not ours.
 */
export const CONTESTED = {
  // Several references put Jakku in the Inner Rim, but this map's own survey
  // record files it under I-13 / Expansion Region, directly and not by
  // inference, and the index agrees on the square. The map wins on its own map.
  Jakku: { ours: 'Expansion Region', elsewhere: 'Inner Rim Territories' },
}
