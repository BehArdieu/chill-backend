import { parsePassionQuery } from './passion-slugs';

describe('parsePassionQuery', () => {
  it('ne filtre pas quand le paramètre est absent', () => {
    expect(parsePassionQuery(undefined)).toBeUndefined();
  });

  it('garde les slugs connus et ignore le reste', () => {
    expect(parsePassionQuery('sport, danse, musique,sport')).toEqual(['sport', 'musique']);
    expect(parsePassionQuery('  art , cinema ')).toEqual(['art', 'cinema']);
  });

  it('renvoie une liste vide si aucun slug n’est connu', () => {
    expect(parsePassionQuery('danse')).toEqual([]);
    expect(parsePassionQuery('')).toEqual([]);
  });
});
