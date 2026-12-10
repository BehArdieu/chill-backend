import { isEventOrganizer, joinConflict, maxParticipantsFits, participantName, spotsLeft } from './event-capacity';

describe('capacité des événements', () => {
  it('reconnaît l’organisateur sans tenir compte de la casse', () => {
    expect(isEventOrganizer('AbC', 'abc')).toBe(true);
    expect(isEventOrganizer('other', 'abc')).toBe(false);
    expect(isEventOrganizer(null, 'abc')).toBe(false);
  });

  it('autorise le join sous la limite et le refuse sinon', () => {
    expect(joinConflict(false, 2, 3)).toBeNull();
    expect(joinConflict(true, 1, 3)).toBe('already');
    expect(joinConflict(false, 3, 3)).toBe('full');
    expect(joinConflict(false, 4, null)).toBeNull();
  });

  it('accepte une nouvelle capacité au moins égale aux inscrits', () => {
    expect(maxParticipantsFits(3, 3)).toBe(true);
    expect(maxParticipantsFits(4, 3)).toBe(true);
    expect(maxParticipantsFits(2, 3)).toBe(false);
    expect(maxParticipantsFits(0, 0)).toBe(false);
  });

  it('calcule les places restantes', () => {
    expect(spotsLeft(2, 5)).toBe(3);
    expect(spotsLeft(5, 5)).toBe(0);
    expect(spotsLeft(6, 5)).toBe(0);
    expect(spotsLeft(1, null)).toBeNull();
  });

  it('compose le nom affiché', () => {
    expect(participantName({ username: 'ada', first_name: 'Ada', last_name: 'Lovelace' })).toBe('Ada Lovelace');
    expect(participantName({ username: 'ada', first_name: '', last_name: '' })).toBe('ada');
  });
});
