import { Module } from '@nestjs/common';
import { EventsController } from './events.controller';
import { EventMessagesService } from './event-messages.service';
import { EventReminderService } from './event-reminder.service';
import { EventsService } from './events.service';

@Module({
  controllers: [EventsController],
  providers: [EventsService, EventReminderService, EventMessagesService],
  exports: [EventsService],
})
export class EventsModule {}
