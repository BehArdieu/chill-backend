import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module';
import { ClerkAvatarService } from './clerk-avatar.service';

@Module({
  imports: [PrismaModule],
  providers: [ClerkAvatarService],
  exports: [ClerkAvatarService],
})
export class ClerkAvatarModule {}
