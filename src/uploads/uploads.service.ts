import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../common/prisma/prisma.service';
import { isEventOrganizer } from '../events/event-capacity';
import { detectImageType } from './image-type';
import { StorageService } from './storage.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class UploadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async uploadEventImage(userId: string, file: { buffer: Buffer } | undefined, eventId?: string) {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('Fichier manquant : champ multipart « file » requis');
    }
    const type = detectImageType(file.buffer);
    if (!type) {
      throw new UnsupportedMediaTypeException('Format non supporté : JPEG, PNG ou WebP uniquement');
    }

    const scope = await this.scopeFor(userId, eventId);
    const key = `events/${scope}/${randomUUID()}.${type.ext}`;
    const url = await this.storage.put(key, file.buffer, type.mime);
    return { url, content_type: type.mime, size: file.buffer.length };
  }

  private async scopeFor(userId: string, eventId?: string) {
    const id = eventId?.trim();
    if (!id) {
      return `users/${userId}`;
    }
    if (!UUID.test(id)) {
      throw new BadRequestException('event_id doit être un UUID');
    }
    const event = await this.prisma.event.findUnique({
      where: { id },
      select: { created_by: true, is_active: true },
    });
    if (!event || !event.is_active) {
      throw new NotFoundException('Événement non trouvé');
    }
    if (!isEventOrganizer(event.created_by, userId)) {
      throw new ForbiddenException('Seul le créateur peut modifier l’image de cet événement');
    }
    return id;
  }
}
