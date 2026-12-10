import { eventsInFavoriteOrder, withIsFavorite } from './event-favorite';

const picnic = { id: 'Evt-Picnic', title: 'Pique-nique', passion: 'cuisine' };
const run = { id: 'evt-run', title: 'Footing', passion: 'sport' };

describe('favoris', () => {
  it('marque is_favorite sans tenir compte de la casse', () => {
    expect(withIsFavorite([picnic, run], ['evt-picnic'])).toEqual([
      { ...picnic, is_favorite: true },
      { ...run, is_favorite: false },
    ]);
  });

  it('laisse is_favorite à false sans favori', () => {
    expect(withIsFavorite([run], [])).toEqual([{ ...run, is_favorite: false }]);
  });

  it('garde l’ordre d’ajout et retire les événements annulés absents de la liste', () => {
    expect(eventsInFavoriteOrder(['evt-run', 'evt-picnic', 'evt-gone'], [picnic, run])).toEqual([
      { ...run, is_favorite: true },
      { ...picnic, is_favorite: true },
    ]);
  });
});
