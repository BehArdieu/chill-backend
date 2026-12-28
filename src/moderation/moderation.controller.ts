import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateReportDto } from './dto/create-report.dto';
import { ModerationService } from './moderation.service';

@ApiTags('moderation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ModerationController {
  constructor(private readonly moderation: ModerationService) {}

  @Post('reports')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Signaler un événement, un message d’événement ou un utilisateur' })
  @ApiResponse({ status: 201, description: '{ id, status, created_at }. Un second signalement de la même cible met à jour le motif. Un e-mail part vers le support ; s’il échoue, le signalement reste enregistré.' })
  @ApiResponse({ status: 400, description: 'Motif invalide, ou signalement de soi-même / de son propre contenu' })
  @ApiResponse({ status: 404, description: 'Cible introuvable' })
  async report(@Body() dto: CreateReportDto, @Request() req) {
    const data = await this.moderation.report(req.user.id, dto);
    return { success: true, data };
  }

  @Get('users/me/blocks')
  @ApiOperation({ summary: 'Utilisateurs bloqués par la personne connectée' })
  @ApiResponse({ status: 200, description: '[{ id, name, blocked_at }]' })
  async listBlocked(@Request() req) {
    const data = await this.moderation.listBlocked(req.user.id);
    return { success: true, data };
  }

  @Post('users/:id/block')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Bloquer un utilisateur : ses événements et messages disparaissent des fils' })
  @ApiResponse({ status: 200, description: '{ blocked: true }, y compris s’il l’était déjà' })
  @ApiResponse({ status: 400, description: 'Blocage de soi-même' })
  @ApiResponse({ status: 404, description: 'Utilisateur non trouvé' })
  async block(@Param('id', new ParseUUIDPipe()) id: string, @Request() req) {
    const data = await this.moderation.block(req.user.id, id);
    return { success: true, data };
  }

  @Delete('users/:id/block')
  @ApiOperation({ summary: 'Débloquer un utilisateur' })
  @ApiResponse({ status: 200, description: '{ blocked: false }, y compris s’il ne l’était pas' })
  async unblock(@Param('id', new ParseUUIDPipe()) id: string, @Request() req) {
    const data = await this.moderation.unblock(req.user.id, id);
    return { success: true, data };
  }
}
