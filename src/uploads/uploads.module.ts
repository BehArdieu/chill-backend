import { Logger, MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { StorageConfiguredGuard } from './storage-configured.guard';
import { StorageService } from './storage.service';
import { UploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';
import { createUploadRequestLogger } from './upload-request-log';

@Module({
  controllers: [UploadsController],
  providers: [UploadsService, StorageService, StorageConfiguredGuard],
})
export class UploadsModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(createUploadRequestLogger(new Logger('Uploads')))
      .forRoutes({ path: 'uploads/*', method: RequestMethod.ALL });
  }
}
