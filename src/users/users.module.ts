import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { StripeModule } from '../stripe/stripe.module';
import { UsersController } from './users.controller';
import { AccountDeletionService } from './account-deletion.service';
import { ClerkAvatarModule } from './clerk-avatar.module';
import { UsersService } from './users.service';

@Module({
  imports: [EventsModule, StripeModule, ClerkAvatarModule],
  controllers: [UsersController],
  providers: [UsersService, AccountDeletionService],
  exports: [UsersService],
})
export class UsersModule {}
