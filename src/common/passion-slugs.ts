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

const PASSION_SLUG_SET = new Set<string>(PASSION_SLUGS);

/** Absent → undefined (pas de filtre). Présent → slugs connus, inconnus ignorés. */
export function parsePassionQuery(raw?: string): PassionSlug[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const slugs: PassionSlug[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const slug = part.trim();
    if (!PASSION_SLUG_SET.has(slug) || seen.has(slug)) {
      continue;
    }
    seen.add(slug);
    slugs.push(slug as PassionSlug);
  }
  return slugs;
}
