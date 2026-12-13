import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { StripeModule } from '../stripe/stripe.module';
import { UsersController } from './users.controller';
import { AccountDeletionService } from './account-deletion.service';
import { UsersService } from './users.service';

@Module({
  imports: [EventsModule, StripeModule],
  controllers: [UsersController],
  providers: [UsersService, AccountDeletionService],
  exports: [UsersService],
})
export class UsersModule {}
