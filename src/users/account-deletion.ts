export const DELETED_USER_FIRST_NAME = 'Utilisateur';
export const DELETED_USER_LAST_NAME = 'supprimé';

/**
 * La ligne `users` est conservée : les billets et paiements Stripe, les événements passés
 * et les signalements y restent rattachés (obligations comptables et de modération).
 * Toutes les données personnelles sont écrasées et la ligne est désactivée.
 */
export function anonymizedUserData(userId: string) {
  const compact = userId.replace(/-/g, '').toLowerCase();
  return {
    email: `deleted-${compact}@deleted.invalid`,
    username: `deleted_${compact.slice(0, 16)}`,
    first_name: DELETED_USER_FIRST_NAME,
    last_name: DELETED_USER_LAST_NAME,
    password: null,
    clerk_id: null,
    avatar_url: null,
    bio: null,
    location: null,
    birth_date: null,
    interests: [] as string[],
    passions: [] as string[],
    expo_push_token: null,
    is_verified: false,
    is_active: false,
  };
}

/** Un événement actif dont la fin (ou le début, sans fin) n’est pas passée. */
export function isUpcomingEvent(
  event: { start_date: Date; end_date: Date | null },
  now: Date,
): boolean {
  const end = event.end_date ?? event.start_date;
  return end.getTime() >= now.getTime();
}
