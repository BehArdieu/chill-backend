export const PASSION_SLUGS = [
  'sport',
  'musique',
  'jeux',
  'cuisine',
  'art',
  'lecture',
  'cinema',
  'voyage',
  'fitness',
  'photo',
] as const;

export type PassionSlug = (typeof PASSION_SLUGS)[number];
