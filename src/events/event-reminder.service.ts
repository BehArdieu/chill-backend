import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { sendExpoPush } from '../notifications/expo-push';
import { INBOX_TYPES, saveInboxNotification } from '../notifications/inbox';
import {
  REMINDER_INTERVAL_MS,
  REMINDER_LEAD_MS,
  isReminderDue,
  reminderPush,
  reminderRecipients,
} from './event-reminder';

@Injectable()
export class EventReminderService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    void this.tick();
    this.timer = setInterval(() => void this.tick(), REMINDER_INTERVAL_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  private async tick() {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      await this.sendDueReminders(new Date());
    } catch {
      console.error('Rappel Expo non traité');
    } finally {
      this.running = false;
    }
  }

  async sendDueReminders(now: Date) {
    const events = await this.prisma.event.findMany({
      where: {
        is_active: true,
        start_date: {
          gt: now,
          lte: new Date(now.getTime() + REMINDER_LEAD_MS),
        },
      },
      select: {
        id: true,
        title: true,
        start_date: true,
        created_by_user: { select: { id: true, expo_push_token: true } },
        participants: {
          select: { user: { select: { id: true, expo_push_token: true } } },
        },
      },
    });

    for (const event of events) {
      if (!isReminderDue(event.start_date, now) || !event.created_by_user) {
        continue;
      }

      const recipients = reminderRecipients({
        creator: event.created_by_user,
        participants: event.participants.flatMap((participant) =>
          participant.user ? [participant.user] : [],
        ),
      });

      for (const recipient of recipients) {
        const claimed = await this.claim(event.id, recipient.id);
        if (!claimed) {
          continue;
        }
        const push = reminderPush(recipient.token, event.title);
        await saveInboxNotification(this.prisma, {
          userId: recipient.id,
          type: INBOX_TYPES.reminder,
          title: push.title,
          body: push.body,
          eventId: event.id,
        });
        try {
          await sendExpoPush(push);
        } catch {
          console.error('Rappel Expo non envoyé');
        }
      }
    }
  }

  private async claim(eventId: string, userId: string): Promise<boolean> {
    try {
      await this.prisma.eventPushReminder.create({
        data: { event_id: eventId, user_id: userId },
      });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return false;
      }
      throw error;
    }
  }
}
