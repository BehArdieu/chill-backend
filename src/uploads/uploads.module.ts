import { Module } from '@nestjs/common';
import { StorageConfiguredGuard } from './storage-configured.guard';
import { StorageService } from './storage.service';
import { UploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';

@Module({
  controllers: [UploadsController],
  providers: [UploadsService, StorageService, StorageConfiguredGuard],
})
export class UploadsModule {}
