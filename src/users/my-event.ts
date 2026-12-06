import { spotsLeft } from '../events/event-capacity';

export function toMyEvent(event: {
  id: string;
  title: string;
  passion: string | null;
  start_date: Date;
  max_participants: number | null;
  _count: { participants: number };
}) {
  return {
    id: event.id,
    title: event.title,
    passion: event.passion,
    start_date: event.start_date,
    max_participants: event.max_participants,
    participants_count: event._count.participants,
    spots_left: spotsLeft(event._count.participants, event.max_participants),
  };
}
