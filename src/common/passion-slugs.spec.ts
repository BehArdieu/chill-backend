import { categoryToPassion, eventCategoryForCreate, parsePassionQuery, passionsForList } from './passion-slugs';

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

  it('mappe les catégories connues, dont Tech vers tech', () => {
    expect(categoryToPassion('Art')).toBe('art');
    expect(categoryToPassion('Sport')).toBe('sport');
    expect(categoryToPassion('Musique')).toBe('musique');
    expect(categoryToPassion('Cuisine')).toBe('cuisine');
    expect(categoryToPassion('Voyage')).toBe('voyage');
    expect(categoryToPassion('Bien-être')).toBe('fitness');
    expect(categoryToPassion('Tech')).toBe('tech');
    expect(eventCategoryForCreate('tech')).toBe('Tech');
  });

  it('dérive le libellé si category est absente et garde celle envoyée', () => {
    expect(eventCategoryForCreate('art')).toBe('Art');
    expect(eventCategoryForCreate('sport', 'Sport')).toBe('Sport');
    expect(eventCategoryForCreate('musique', '  ')).toBe('Musique');
  });

  it('filtre la liste par passion, en mappant category seulement en secours', () => {
    expect(passionsForList(undefined, 'Art')).toEqual(['art']);
    expect(passionsForList(undefined, 'Tech')).toEqual(['tech']);
    expect(passionsForList(['sport'], 'Art')).toEqual(['sport']);
  });
});
