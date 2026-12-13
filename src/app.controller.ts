import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { readStorageSettings } from './uploads/storage.service';

@ApiTags('health')
@Controller()
export class AppController {
  constructor(private readonly config: ConfigService) {}

  @Get()
  @ApiOperation({ summary: 'Santé du service (liveness)' })
  health() {
    return {
      status: 'ok',
      service: 'chill-backend',
      uploads_configured: readStorageSettings((key) => this.config.get<string>(key)) !== null,
      timestamp: new Date().toISOString(),
    };
  }
}
