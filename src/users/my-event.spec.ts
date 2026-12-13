import { toMyEvent } from './my-event';

describe('toMyEvent', () => {
  it('expose le contrat et les places restantes', () => {
    const card = toMyEvent({
      id: 'evt-1',
      title: 'Run',
      passion: 'sport',
      image_url: 'https://cdn.example.com/events/evt-1/photo.jpg',
      start_date: new Date('2026-12-20T18:00:00.000Z'),
      max_participants: 10,
      _count: { participants: 4 },
    });

    expect(card).toEqual({
      id: 'evt-1',
      title: 'Run',
      passion: 'sport',
      image_url: 'https://cdn.example.com/events/evt-1/photo.jpg',
      video_url: null,
      start_date: new Date('2026-12-20T18:00:00.000Z'),
      max_participants: 10,
      participants_count: 4,
      spots_left: 6,
    });
  });

  it('renvoie null quand l’évènement n’a pas de média', () => {
    const card = toMyEvent({
      id: 'evt-2',
      title: 'Yoga',
      passion: null,
      start_date: new Date('2026-12-21T18:00:00.000Z'),
      max_participants: null,
      _count: { participants: 0 },
    });

    expect(card.image_url).toBeNull();
    expect(card.video_url).toBeNull();
  });
});
