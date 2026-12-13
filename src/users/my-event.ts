import { spotsLeft } from '../events/event-capacity';

export function toMyEvent(event: {
  id: string;
  title: string;
  passion: string | null;
  image_url?: string | null;
  video_url?: string | null;
  start_date: Date;
  max_participants: number | null;
  _count: { participants: number };
}) {
  return {
    id: event.id,
    title: event.title,
    passion: event.passion,
    image_url: event.image_url ?? null,
    video_url: event.video_url ?? null,
    start_date: event.start_date,
    max_participants: event.max_participants,
    participants_count: event._count.participants,
    spots_left: spotsLeft(event._count.participants, event.max_participants),
  };
}
