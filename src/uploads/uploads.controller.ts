import { Body, Controller, HttpCode, HttpStatus, Post, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { MAX_IMAGE_BYTES } from './image-type';
import { StorageConfiguredGuard } from './storage-configured.guard';
import { UploadsService } from './uploads.service';

@ApiTags('uploads')
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post('event-image')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, StorageConfiguredGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }))
  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary', description: 'JPEG, PNG ou WebP, 5 Mo maximum' },
        event_id: {
          type: 'string',
          format: 'uuid',
          description: 'Optionnel. Si présent, l’appelant doit être le créateur de cet événement.',
        },
      },
    },
  })
  @ApiOperation({ summary: 'Envoyer la photo d’un événement. Renvoie l’URL publique à passer en image_url.' })
  @ApiResponse({ status: 201, description: '{ success, data: { url, content_type, size } }' })
  @ApiResponse({ status: 400, description: 'Fichier manquant ou event_id invalide' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  @ApiResponse({ status: 403, description: 'event_id fourni : réservé au créateur de l’événement' })
  @ApiResponse({ status: 404, description: 'event_id fourni : événement absent ou annulé' })
  @ApiResponse({ status: 413, description: 'Fichier de plus de 5 Mo' })
  @ApiResponse({ status: 415, description: 'Contenu qui n’est ni JPEG, ni PNG, ni WebP' })
  @ApiResponse({ status: 502, description: 'Le stockage a refusé l’envoi (code storage_unavailable)' })
  @ApiResponse({ status: 503, description: 'Stockage non configuré (code storage_not_configured)' })
  async eventImage(
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Body('event_id') eventId: string | undefined,
    @Request() req,
  ) {
    const data = await this.uploads.uploadEventImage(req.user.id, file, eventId);
    return { success: true, data };
  }
}
