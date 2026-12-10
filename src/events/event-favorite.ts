export function withIsFavorite<T extends { id: string }>(
  events: T[],
  favoriteEventIds: Iterable<string>,
): Array<T & { is_favorite: boolean }> {
  const favorites = new Set(Array.from(favoriteEventIds, (id) => id.toLowerCase()));
  return events.map((event) => ({
    ...event,
    is_favorite: favorites.has(event.id.toLowerCase()),
  }));
}

/** Conserve l’ordre d’ajout (déjà trié) et écarte les événements absents, donc annulés. */
export function eventsInFavoriteOrder<T extends { id: string }>(
  favoriteEventIds: string[],
  events: T[],
): Array<T & { is_favorite: true }> {
  const byId = new Map(events.map((event) => [event.id.toLowerCase(), event]));
  return favoriteEventIds.flatMap((id) => {
    const event = byId.get(id.toLowerCase());
    return event ? [{ ...event, is_favorite: true as const }] : [];
  });
}
