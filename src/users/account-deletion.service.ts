import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { EventsService } from '../events/events.service';
import { StripePaymentApi } from '../stripe/stripe-payment.api';
import { ticketVoidIdempotencyKey } from '../stripe/ticket-refund';
import { anonymizedUserData, isUpcomingEvent } from './account-deletion';

export type AccountDeletionResult = {
  deleted: true;
  cancelled_events: number;
  clerk_deleted: boolean;
};

@Injectable()
export class AccountDeletionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly payments: StripePaymentApi,
  ) {}

  async deleteAccount(userId: string): Promise<AccountDeletionResult> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, clerk_id: true },
    });
    if (!user) {
      return { deleted: true, cancelled_events: 0, clerk_deleted: false };
    }

    if (user.clerk_id && !process.env.CLERK_SECRET_KEY) {
      throw new ServiceUnavailableException('Suppression du compte indisponible, réessaie dans un instant');
    }

    // Les billets payés d’un événement à venir sont remboursés par l’annulation
    // (même chemin que l’annulation par l’organisateur, reprise Stripe incluse).
    const cancelled = await this.cancelUpcomingEvents(userId);
    // Avant toute écriture : un PaymentIntent encore ouvert pourrait être payé après coup.
    await this.voidPendingTickets(userId);

    // Clerk d’abord : si ça échoue, le profil reste utilisable et l’app peut réessayer.
    const clerkDeleted = await this.deleteClerkUser(user.clerk_id);
    if (user.clerk_id && !clerkDeleted) {
      throw new ServiceUnavailableException('Suppression du compte indisponible, réessaie dans un instant');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.eventParticipant.deleteMany({ where: { user_id: userId } });
      await tx.eventFavorite.deleteMany({ where: { user_id: userId } });
      await tx.eventPushReminder.deleteMany({ where: { user_id: userId } });
      await tx.eventMessage.deleteMany({ where: { author_id: userId } });
      await tx.notification.deleteMany({ where: { user_id: userId } });
      await tx.communityMember.deleteMany({ where: { user_id: userId } });
      // Les réactions des autres sur ses posts bloquent post.deleteMany si la FK prod n’est pas en CASCADE.
      await tx.reaction.deleteMany({
        where: { OR: [{ user_id: userId }, { post: { author_id: userId } }] },
      });
      await tx.media.deleteMany({ where: { user_id: userId } });
      await tx.message.deleteMany({
        where: { OR: [{ sender_id: userId }, { receiver_id: userId }] },
      });
      await tx.post.deleteMany({ where: { author_id: userId } });
      await tx.userBlock.deleteMany({
        where: { OR: [{ blocker_id: userId }, { blocked_id: userId }] },
      });
      await tx.user.update({
        where: { id: userId },
        data: anonymizedUserData(userId),
        select: { id: true },
      });
    });

    return { deleted: true, cancelled_events: cancelled, clerk_deleted: clerkDeleted };
  }

  private async cancelUpcomingEvents(userId: string): Promise<number> {
    const events = await this.prisma.event.findMany({
      where: { created_by: userId, is_active: true },
      select: { id: true, start_date: true, end_date: true },
    });
    const now = new Date();
    let cancelled = 0;
    for (const event of events) {
      if (!isUpcomingEvent(event, now)) {
        continue;
      }
      try {
        await this.events.cancel(event.id, userId);
        cancelled += 1;
      } catch (error) {
        // Déjà annulé entre-temps : rien à faire. Le reste doit remonter.
        if ((error as { status?: number })?.status !== 409) {
          throw error;
        }
      }
    }
    return cancelled;
  }

  private async voidPendingTickets(userId: string): Promise<void> {
    const tickets = await this.prisma.eventTicket.findMany({
      where: {
        user_id: userId,
        status: 'pending',
        intent_voided_at: null,
        stripe_payment_intent_id: { not: null },
      },
      select: { id: true, stripe_payment_intent_id: true },
    });
    for (const ticket of tickets) {
      if (!this.payments.hasSecretKey()) {
        throw new ServiceUnavailableException('Paiement indisponible, réessaie dans un instant');
      }
      await this.payments.cancelOpenPaymentIntent(
        ticket.stripe_payment_intent_id as string,
        ticketVoidIdempotencyKey(ticket.id),
      );
      await this.prisma.eventTicket.update({
        where: { id: ticket.id },
        data: { intent_voided_at: new Date() },
        select: { id: true },
      });
    }
  }

  /** Sans clerk_id : rien à faire côté Clerk. 404 : déjà supprimé. */
  private async deleteClerkUser(clerkId: string | null): Promise<boolean> {
    if (!clerkId) {
      return false;
    }
    const secret = process.env.CLERK_SECRET_KEY;
    if (!secret) {
      return false;
    }
    try {
      const response = await fetch(
        `https://api.clerk.com/v1/users/${encodeURIComponent(clerkId)}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${secret}` } },
      );
      return response.ok || response.status === 404;
    } catch {
      console.error('Suppression du compte Clerk non aboutie');
      return false;
    }
  }
}
