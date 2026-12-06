import { Module } from '@nestjs/common';
import { EventsController } from './events.controller';
import { EventReminderService } from './event-reminder.service';
import { EventsService } from './events.service';

@Module({
  controllers: [EventsController],
  providers: [EventsService, EventReminderService],
})
export class EventsModule {}
