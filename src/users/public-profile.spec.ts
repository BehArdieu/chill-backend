import { publicProfileSelect, toPublicProfile } from './public-profile';

describe('profil public', () => {
  it('assemble le prénom et le nom, et renvoie les slugs', () => {
    expect(toPublicProfile({
      id: 'user-1',
      username: 'ada',
      first_name: 'Ada',
      last_name: 'Lovelace',
      passions: ['art', 'tech'],
    })).toEqual({
      id: 'user-1',
      name: 'Ada Lovelace',
      passions: ['art', 'tech'],
    });
  });

  it('retombe sur le username si le nom est vide', () => {
    expect(toPublicProfile({
      id: 'user-2',
      username: 'ada',
      first_name: '  ',
      last_name: '',
      passions: [],
    }).name).toBe('ada');
  });

  it('ne sélectionne aucun champ secret', () => {
    expect(Object.keys(publicProfileSelect).sort()).toEqual([
      'first_name',
      'id',
      'last_name',
      'passions',
      'username',
    ]);
  });
});
