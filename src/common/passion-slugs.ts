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

export const PASSION_LABELS: Record<PassionSlug, string> = {
  sport: 'Sport',
  musique: 'Musique',
  jeux: 'Jeux',
  cuisine: 'Cuisine',
  art: 'Art',
  lecture: 'Lecture',
  cinema: 'Cinéma',
  voyage: 'Voyage',
  fitness: 'Fitness',
  photo: 'Photo',
};

/**
 * Libellé ou slug de category → passion.
 * Tech n'a pas d'équivalent parmi les slugs : il reste sans passion.
 * Bien-être est rattaché à fitness, le slug le plus proche.
 * Garder cette table alignée avec la migration de backfill.
 */
const CATEGORY_TO_PASSION: Record<string, PassionSlug> = {
  art: 'art',
  sport: 'sport',
  musique: 'musique',
  music: 'musique',
  cuisine: 'cuisine',
  voyage: 'voyage',
  jeux: 'jeux',
  jeu: 'jeux',
  lecture: 'lecture',
  cinema: 'cinema',
  fitness: 'fitness',
  photo: 'photo',
  'bien-etre': 'fitness',
  'bien etre': 'fitness',
  bienetre: 'fitness',
};

function normalizeCategory(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function isPassionSlug(value: string): value is PassionSlug {
  return PASSION_SLUG_SET.has(value);
}

export function passionLabel(slug: string): string {
  return isPassionSlug(slug) ? PASSION_LABELS[slug] : slug;
}

export function categoryToPassion(category?: string | null): PassionSlug | undefined {
  if (!category || !category.trim()) {
    return undefined;
  }
  return CATEGORY_TO_PASSION[normalizeCategory(category)];
}

/** Ancien client : on garde category. Nouveau client : on la dérive du label. */
export function eventCategoryForCreate(passion: string, category?: string | null): string {
  const trimmed = category?.trim();
  if (trimmed) {
    return trimmed;
  }
  return passionLabel(passion);
}

/**
 * La liste filtre uniquement sur passion.
 * `passions` gagne. Sinon `category` est mappée vers un slug, ou ignorée.
 */
export function passionsForList(
  passions?: readonly string[],
  category?: string | null,
): string[] | undefined {
  if (passions !== undefined) {
    return [...passions];
  }
  const mapped = categoryToPassion(category);
  return mapped ? [mapped] : undefined;
}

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
