import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { isEventOrganizer } from './event-capacity';
import { canAccessEventMessages, toEventMessage } from './event-message';

const authorSelect = {
  id: true,
  username: true,
  first_name: true,
  last_name: true,
} as const;

@Injectable()
export class EventMessagesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(eventId: string, userId: string) {
    await this.assertCanAccess(eventId, userId);
    const rows = await this.prisma.eventMessage.findMany({
      where: { event_id: eventId },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
      select: { id: true, body: true, created_at: true, author_id: true },
    });
    const authors = await this.authorsById(rows.map((row) => row.author_id));
    return rows.map((row) =>
      toEventMessage({ ...row, author: authors.get(row.author_id) ?? null }),
    );
  }

  async create(eventId: string, userId: string, body: string) {
    await this.assertCanAccess(eventId, userId);
    const message = await this.prisma.eventMessage.create({
      data: {
        event_id: eventId,
        author_id: userId,
        body,
      },
      select: { id: true, body: true, created_at: true, author_id: true },
    });
    const author = await this.prisma.user.findUnique({
      where: { id: userId },
      select: authorSelect,
    });
    return toEventMessage({ ...message, author });
  }

  private async assertCanAccess(eventId: string, userId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { created_by: true },
    });
    if (!event) {
      throw new NotFoundException('Événement non trouvé');
    }
    if (isEventOrganizer(event.created_by, userId)) {
      return;
    }

    const participant = await this.prisma.eventParticipant.findUnique({
      where: {
        event_id_user_id: {
          event_id: eventId,
          user_id: userId,
        },
      },
      select: { id: true },
    });
    if (!canAccessEventMessages(false, Boolean(participant))) {
      throw new ForbiddenException('Seuls le créateur et les inscrits peuvent accéder aux messages');
    }
  }

  private async authorsById(authorIds: string[]) {
    const uniqueIds = [...new Set(authorIds)];
    if (uniqueIds.length === 0) {
      return new Map<string, { id: string; username: string; first_name: string; last_name: string }>();
    }
    const users = await this.prisma.user.findMany({
      where: { id: { in: uniqueIds } },
      select: authorSelect,
    });
    return new Map(users.map((user) => [user.id, user]));
  }
}
