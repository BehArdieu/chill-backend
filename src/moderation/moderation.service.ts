import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { describeMailError, MailService } from '../mail/mail.service';
import { CreateReportDto } from './dto/create-report.dto';
import { cleanReportDetails, isSelf } from './moderation';
import { buildReportEmail } from './report-email';

@Injectable()
export class ModerationService {
  private readonly logger = new Logger(ModerationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async report(reporterId: string, dto: CreateReportDto) {
    if (dto.target_type === 'user' && isSelf(reporterId, dto.target_id)) {
      throw new BadRequestException('Tu ne peux pas te signaler toi-même');
    }
    const authorId = await this.assertTargetExists(dto.target_type, dto.target_id);
    if (authorId && isSelf(reporterId, authorId)) {
      throw new BadRequestException('Tu ne peux pas signaler ton propre contenu');
    }

    const details = cleanReportDetails(dto.details);
    const report = await this.prisma.contentReport.upsert({
      where: {
        reporter_id_target_type_target_id: {
          reporter_id: reporterId,
          target_type: dto.target_type,
          target_id: dto.target_id,
        },
      },
      create: {
        reporter_id: reporterId,
        target_type: dto.target_type,
        target_id: dto.target_id,
        reason: dto.reason,
        details,
      },
      update: { reason: dto.reason, details },
      select: { id: true, status: true, created_at: true },
    });
    await this.notifySupport(reporterId, dto, report.created_at);
    return report;
  }

  async block(blockerId: string, blockedId: string) {
    if (isSelf(blockerId, blockedId)) {
      throw new BadRequestException('Tu ne peux pas te bloquer toi-même');
    }
    const target = await this.prisma.user.findUnique({
      where: { id: blockedId },
      select: { id: true, is_active: true },
    });
    if (!target || !target.is_active) {
      throw new NotFoundException('Utilisateur non trouvé');
    }
    await this.prisma.userBlock.upsert({
      where: { blocker_id_blocked_id: { blocker_id: blockerId, blocked_id: blockedId } },
      create: { blocker_id: blockerId, blocked_id: blockedId },
      update: {},
    });
    return { blocked: true };
  }

  async unblock(blockerId: string, blockedId: string) {
    await this.prisma.userBlock.deleteMany({
      where: { blocker_id: blockerId, blocked_id: blockedId },
    });
    return { blocked: false };
  }

  async listBlocked(blockerId: string) {
    const rows = await this.prisma.userBlock.findMany({
      where: { blocker_id: blockerId },
      orderBy: { created_at: 'desc' },
      select: {
        created_at: true,
        blocked: {
          select: { id: true, username: true, first_name: true, last_name: true, is_active: true },
        },
      },
    });
    return rows
      .filter((row) => row.blocked.is_active)
      .map((row) => ({
        id: row.blocked.id,
        name:
          [row.blocked.first_name, row.blocked.last_name].filter(Boolean).join(' ').trim() ||
          row.blocked.username,
        blocked_at: row.created_at,
      }));
  }

  /** L’échec d’e-mail ne doit jamais faire échouer le signalement déjà enregistré. */
  private async notifySupport(reporterId: string, dto: CreateReportDto, reportedAt: Date) {
    try {
      const reporter = await this.prisma.user.findUnique({
        where: { id: reporterId },
        select: { username: true, first_name: true, last_name: true },
      });
      const mail = buildReportEmail({
        targetType: dto.target_type,
        targetId: dto.target_id,
        reason: dto.reason,
        reporterId,
        reporter,
        reportedAt,
      });
      await this.mail.send(mail);
    } catch (error) {
      this.logger.error(
        `Échec de l’e-mail de signalement type=${dto.target_type} id=${dto.target_id} : ${describeMailError(error)}`,
      );
    }
  }

  /** Renvoie l’auteur de la cible (null pour un utilisateur) ou lève 404. */
  private async assertTargetExists(
    type: CreateReportDto['target_type'],
    id: string,
  ): Promise<string | null> {
    if (type === 'event') {
      const event = await this.prisma.event.findUnique({
        where: { id },
        select: { created_by: true },
      });
      if (!event) {
        throw new NotFoundException('Événement non trouvé');
      }
      return event.created_by;
    }
    if (type === 'event_message') {
      const message = await this.prisma.eventMessage.findUnique({
        where: { id },
        select: { author_id: true },
      });
      if (!message) {
        throw new NotFoundException('Message non trouvé');
      }
      return message.author_id;
    }
    const user = await this.prisma.user.findUnique({ where: { id }, select: { id: true } });
    if (!user) {
      throw new NotFoundException('Utilisateur non trouvé');
    }
    return null;
  }
}
