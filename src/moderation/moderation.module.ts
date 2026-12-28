import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { ModerationController } from './moderation.controller';
import { ModerationService } from './moderation.service';

@Module({
  imports: [MailModule],
  controllers: [ModerationController],
  providers: [ModerationService],
})
export class ModerationModule {}
