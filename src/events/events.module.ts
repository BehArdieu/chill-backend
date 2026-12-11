import { Module } from '@nestjs/common';
import { StripeModule } from '../stripe/stripe.module';
import { EventsController } from './events.controller';
import { EventMessagesService } from './event-messages.service';
import { EventReminderService } from './event-reminder.service';
import { EventTicketsService } from './event-tickets.service';
import { EventsService } from './events.service';

@Module({
  imports: [StripeModule],
  controllers: [EventsController],
  providers: [EventsService, EventReminderService, EventMessagesService, EventTicketsService],
  exports: [EventsService],
})
export class EventsModule {}
