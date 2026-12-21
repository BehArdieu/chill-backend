import { publicProfileSelect, toPublicProfile } from './public-profile';

describe('profil public', () => {
  it('assemble le prénom et le nom, et renvoie les slugs', () => {
    expect(toPublicProfile({
      id: 'user-1',
      username: 'ada',
      first_name: 'Ada',
      last_name: 'Lovelace',
      avatar_url: 'https://img.clerk.com/ada.png',
      passions: ['art', 'tech'],
    })).toEqual({
      id: 'user-1',
      name: 'Ada Lovelace',
      avatar_url: 'https://img.clerk.com/ada.png',
      passions: ['art', 'tech'],
    });
  });

  it('retombe sur le username si le nom est vide', () => {
    expect(toPublicProfile({
      id: 'user-2',
      username: 'ada',
      first_name: '  ',
      last_name: '',
      avatar_url: '  ',
      passions: [],
    })).toMatchObject({ name: 'ada', avatar_url: null });
  });

  it('ne sélectionne aucun champ secret', () => {
    expect(Object.keys(publicProfileSelect).sort()).toEqual([
      'avatar_url',
      'first_name',
      'id',
      'last_name',
      'passions',
      'username',
    ]);
  });
});
