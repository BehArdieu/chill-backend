import { toMyEvent } from './my-event';

describe('toMyEvent', () => {
  it('expose le contrat et les places restantes', () => {
    const card = toMyEvent({
      id: 'evt-1',
      title: 'Run',
      passion: 'sport',
      start_date: new Date('2026-12-20T18:00:00.000Z'),
      max_participants: 10,
      _count: { participants: 4 },
    });

    expect(card).toEqual({
      id: 'evt-1',
      title: 'Run',
      passion: 'sport',
      start_date: new Date('2026-12-20T18:00:00.000Z'),
      max_participants: 10,
      participants_count: 4,
      spots_left: 6,
    });
  });
});
