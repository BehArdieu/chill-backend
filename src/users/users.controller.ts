import { 
  Controller, 
  Get, 
  Put, 
  Patch,
  Delete,
  Post,
  Param, 
  Body, 
  Query, 
  UseGuards, 
  Request,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { EventsService } from '../events/events.service';
import { StripeConnectService } from '../stripe/stripe-connect.service';
import { UsersService } from './users.service';
import { AccountDeletionService } from './account-deletion.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdatePassionsDto } from './dto/update-passions.dto';
import { SavePushTokenDto } from './dto/save-push-token.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly eventsService: EventsService,
    private readonly stripeConnect: StripeConnectService,
    private readonly accountDeletion: AccountDeletionService,
  ) {}

  @Patch('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remplacer les passions de l\'utilisateur connecté' })
  @ApiResponse({ status: 200, description: 'Passions mises à jour' })
  @ApiResponse({ status: 400, description: 'Slug non autorisé' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  async updatePassions(@Body() dto: UpdatePassionsDto, @Request() req) {
    const user = await this.usersService.replacePassions(req.user.id, dto.passions);
    return {
      success: true,
      data: user,
    };
  }

  @Delete('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Supprimer le compte de l’utilisateur connecté',
    description:
      'Annule les événements à venir créés par l’utilisateur (billets payés remboursés), annule les paiements en attente, ' +
      'supprime ses favoris, messages, notifications et participations, anonymise le profil et supprime le compte Clerk si possible. ' +
      'Les billets et paiements déjà réglés sont conservés (obligations comptables), rattachés à un profil anonymisé.',
  })
  @ApiResponse({ status: 200, description: '{ deleted, cancelled_events, clerk_deleted }' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  @ApiResponse({ status: 503, description: 'Stripe indisponible : paiement en attente non annulable, réessayer' })
  async deleteMe(@Request() req) {
    const data = await this.accountDeletion.deleteAccount(req.user.id);
    return { success: true, data };
  }

  @Post('me/push-token')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remplacer le token Expo Push de l\'utilisateur connecté' })
  @ApiResponse({ status: 200, description: 'Token enregistré' })
  @ApiResponse({ status: 400, description: 'Token Expo Push invalide' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  async savePushToken(@Body() dto: SavePushTokenDto, @Request() req) {
    await this.usersService.replacePushToken(req.user.id, dto.token);
    return { success: true };
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Profil public d\'un utilisateur' })
  @ApiResponse({ status: 200, description: '{ id, name, passions, avatar_url }' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  @ApiResponse({ status: 404, description: 'Utilisateur non trouvé' })
  async findOne(@Param('id') id: string, @Request() req) {
    return this.usersService.findById(id, req.user.id);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Modifier le profil utilisateur' })
  @ApiResponse({ status: 200, description: 'Profil mis à jour' })
  @ApiResponse({ status: 403, description: 'Non autorisé' })
  async update(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
    @Request() req,
  ) {
    const updatedUser = await this.usersService.update(id, updateUserDto, req.user.id);
    return {
      success: true,
      message: 'Profil mis à jour avec succès',
      data: updatedUser,
    };
  }

  @Get('search')
  @ApiOperation({ summary: 'Rechercher des utilisateurs' })
  @ApiQuery({ name: 'q', description: 'Terme de recherche' })
  @ApiQuery({ name: 'limit', required: false, description: 'Nombre de résultats' })
  @ApiQuery({ name: 'offset', required: false, description: 'Décalage' })
  @ApiResponse({ status: 200, description: 'Résultats de recherche' })
  async search(
    @Query('q') query: string,
    @Query('limit') limit: string = '10',
    @Query('offset') offset: string = '0',
  ) {
    if (!query) {
      return {
        success: false,
        error: 'Paramètre de recherche requis',
      };
    }

    const users = await this.usersService.search(
      query,
      parseInt(limit),
      parseInt(offset),
    );

    return {
      success: true,
      data: users,
    };
  }

  @Get(':id/communities')
  @ApiOperation({ summary: 'Communautés d\'un utilisateur' })
  @ApiResponse({ status: 200, description: 'Liste des communautés' })
  async getUserCommunities(@Param('id') id: string) {
    const communities = await this.usersService.getUserCommunities(id);
    return {
      success: true,
      data: communities,
    };
  }

  @Get('me/stripe-connect')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'État du compte Stripe Connect, relu chez Stripe puis replié sur la base' })
  @ApiResponse({ status: 200, description: '{ has_account, charges_enabled, payouts_enabled, details_submitted }' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  async stripeConnectStatus(@Request() req) {
    const data = await this.stripeConnect.status(req.user.id);
    return { success: true, data };
  }

  @Post('me/stripe-connect/onboarding')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Créer le compte Express si besoin et renvoyer le lien d\'onboarding' })
  @ApiResponse({ status: 200, description: '{ url }' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  @ApiResponse({ status: 503, description: 'Stripe non configuré, ou URL de retour absente' })
  async stripeConnectOnboarding(@Request() req) {
    const data = await this.stripeConnect.onboardingLink(req.user.id);
    return { success: true, data };
  }

  @Get('me/favorites')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Événements favoris actifs de l\'utilisateur connecté' })
  @ApiResponse({ status: 200, description: 'Même forme que GET /events, triés par ajout décroissant' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  async favorites(@Request() req) {
    const events = await this.eventsService.listFavorites(req.user.id);
    return {
      success: true,
      data: events,
    };
  }

  @Get('me/events')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Événements créés et rejoints par l\'utilisateur connecté' })
  @ApiResponse({ status: 200, description: '{ created, joined }' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  async myEvents(@Request() req) {
    return this.usersService.myEvents(req.user.id);
  }

  @Get(':id/events')
  @ApiOperation({ summary: 'Événements d\'un utilisateur' })
  @ApiQuery({ name: 'status', required: false, description: 'Statut de participation' })
  @ApiResponse({ status: 200, description: 'Liste des événements' })
  async getUserEvents(
    @Param('id') id: string,
    @Query('status') status?: string,
  ) {
    const events = await this.usersService.getUserEvents(id, status);
    return {
      success: true,
      data: events,
    };
  }
}
