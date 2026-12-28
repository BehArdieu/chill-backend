import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { sendExpoPush } from '../notifications/expo-push';
import { INBOX_TYPES, saveInboxNotification } from '../notifications/inbox';
import { isEventOrganizer } from './event-capacity';
import { blockedUserIds, isHiddenPair } from '../moderation/blocks';
import { canAccessEventMessages, messagePush, messagePushRecipients, toEventMessage } from './event-message';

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
    const blocked = await blockedUserIds(this.prisma, userId);
    const rows = await this.prisma.eventMessage.findMany({
      where: {
        event_id: eventId,
        ...(blocked.length > 0 ? { author_id: { notIn: blocked } } : {}),
      },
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
    const created = toEventMessage({ ...message, author });
    await this.notifyOthers(eventId, userId, created.author.name);
    return created;
  }

  private async notifyOthers(eventId: string, authorId: string, authorName: string) {
    try {
      const event = await this.prisma.event.findUnique({
        where: { id: eventId },
        select: {
          title: true,
          created_by_user: { select: { id: true, expo_push_token: true } },
          participants: {
            select: { user: { select: { id: true, expo_push_token: true } } },
          },
        },
      });
      if (!event?.created_by_user) {
        return;
      }

      const recipients = messagePushRecipients({
        authorId,
        creator: event.created_by_user,
        participants: event.participants.flatMap((participant) =>
          participant.user ? [participant.user] : [],
        ),
      });

      await Promise.all(
        recipients.map(async (recipient) => {
          const push = messagePush(recipient.token, authorName, event.title);
          await saveInboxNotification(this.prisma, {
            userId: recipient.id,
            type: INBOX_TYPES.message,
            title: push.title,
            body: push.body,
            eventId,
          });
          try {
            await sendExpoPush(push);
          } catch {
            console.error('Notification Expo non envoyée');
          }
        }),
      );
    } catch {
      console.error('Notification Expo non envoyée');
    }
  }

  private async assertCanAccess(eventId: string, userId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { created_by: true, is_active: true },
    });
    if (!event) {
      throw new NotFoundException('Événement non trouvé');
    }

    if (await isHiddenPair(this.prisma, userId, event.created_by)) {
      throw new NotFoundException('Événement non trouvé');
    }

    const creator = isEventOrganizer(event.created_by, userId);
    if (!creator) {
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
    if (!event.is_active) {
      throw new ConflictException('Événement annulé');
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
