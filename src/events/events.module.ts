import { Module } from '@nestjs/common';
import { StripeModule } from '../stripe/stripe.module';
import { ClerkAvatarModule } from '../users/clerk-avatar.module';
import { EventsController } from './events.controller';
import { EventMessagesService } from './event-messages.service';
import { EventReminderService } from './event-reminder.service';
import { EventTicketsService } from './event-tickets.service';
import { EventsService } from './events.service';
import { TicketRefundService } from './ticket-refund.service';

@Module({
  imports: [StripeModule, ClerkAvatarModule],
  controllers: [EventsController],
  providers: [EventsService, EventReminderService, EventMessagesService, EventTicketsService, TicketRefundService],
  exports: [EventsService],
})
export class EventsModule {}
