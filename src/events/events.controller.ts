import { 
  Controller, 
  Get, 
  Post, 
  Patch,
  Delete, 
  Param, 
  Body, 
  Query, 
  UseGuards, 
  Request,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { EventsService } from './events.service';
import { EventMessagesService } from './event-messages.service';
import { EventTicketsService } from './event-tickets.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { CreateEventMessageDto } from './dto/create-event-message.dto';
import { CheckInDto } from './dto/check-in.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { parsePassionQuery } from '../common/passion-slugs';
import { parseNearbyQuery } from './nearby-query';

@ApiTags('events')
@Controller('events')
export class EventsController {
  constructor(
    private readonly eventsService: EventsService,
    private readonly eventMessagesService: EventMessagesService,
    private readonly eventTicketsService: EventTicketsService,
  ) {}

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Liste des événements' })
  @ApiQuery({
    name: 'category',
    required: false,
    deprecated: true,
    description: 'Déprécié. Mappé vers un slug de passion s\'il est connu (Art, Sport, Tech, Bien-être…), sinon ignoré.',
  })
  @ApiQuery({ name: 'community_id', required: false, description: 'ID de la communauté' })
  @ApiQuery({ name: 'start_date', required: false, description: 'Date de début' })
  @ApiQuery({ name: 'end_date', required: false, description: 'Date de fin' })
  @ApiQuery({ name: 'search', required: false, description: 'Recherche' })
  @ApiQuery({
    name: 'passions',
    required: false,
    description: 'Slugs séparés par des virgules. Les slugs inconnus sont ignorés.',
  })
  @ApiQuery({ name: 'lat', required: false, description: 'Latitude. Requise avec lng.' })
  @ApiQuery({ name: 'lng', required: false, description: 'Longitude. Requise avec lat.' })
  @ApiQuery({ name: 'radius_km', required: false, description: 'Rayon en km. Défaut 10, maximum 50.' })
  @ApiQuery({ name: 'limit', required: false, description: 'Nombre de résultats' })
  @ApiQuery({ name: 'offset', required: false, description: 'Décalage' })
  @ApiResponse({ status: 200, description: 'Liste des événements' })
  @ApiResponse({ status: 400, description: 'lat, lng ou radius_km invalide' })
  async findAll(
    @Request() req,
    @Query('category') category?: string,
    @Query('community_id') community_id?: string,
    @Query('start_date') start_date?: string,
    @Query('end_date') end_date?: string,
    @Query('search') search?: string,
    @Query('passions') passions?: string,
    @Query('lat') lat?: string,
    @Query('lng') lng?: string,
    @Query('radius_km') radius_km?: string,
    @Query('limit') limit: string = '20',
    @Query('offset') offset: string = '0',
  ) {
    const events = await this.eventsService.findAll(
      category,
      community_id,
      start_date,
      end_date,
      parseInt(limit),
      parseInt(offset),
      search,
      parsePassionQuery(passions),
      parseNearbyQuery({ lat, lng, radius_km }),
      req.user?.id,
    );

    return {
      success: true,
      data: events,
    };
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Détails d\'un événement' })
  @ApiResponse({ status: 200, description: 'Détails de l\'événement, avec avatar_url de l\'organisateur et de chaque inscrit' })
  @ApiResponse({ status: 404, description: 'Événement non trouvé' })
  async findOne(@Param('id') id: string, @Request() req) {
    const event = await this.eventsService.findOne(id, req.user?.id);
    return {
      success: true,
      data: event,
    };
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Modifier l\'heure, le lieu, le nombre de places ou le prix' })
  @ApiResponse({ status: 200, description: 'Événement mis à jour, même forme que GET /events/:id' })
  @ApiResponse({ status: 400, description: 'Champ invalide, capacité sous le nombre d\'inscrits, prix modifié avec des participants, ou code stripe_onboarding_required si le prix est payant sans charges_enabled' })
  @ApiResponse({ status: 403, description: 'Réservé au créateur' })
  @ApiResponse({ status: 404, description: 'Événement absent ou annulé' })
  async update(@Param('id') id: string, @Body() dto: UpdateEventDto, @Request() req) {
    const event = await this.eventsService.updateByCreator(id, req.user.id, dto);
    return {
      success: true,
      data: event,
    };
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Créer un événement' })
  @ApiResponse({ status: 201, description: 'Événement créé' })
  @ApiResponse({ status: 400, description: 'Passion invalide, max_participants absent, prix hors bornes, ou code stripe_onboarding_required si le prix est payant sans charges_enabled' })
  async create(@Body() createEventDto: CreateEventDto, @Request() req) {
    const event = await this.eventsService.create(createEventDto, req.user.id);
    return {
      success: true,
      message: 'Événement créé avec succès',
      data: event,
    };
  }

  @Post(':id/favorite')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Ajouter l\'événement aux favoris' })
  @ApiResponse({ status: 200, description: 'Favori enregistré, y compris s\'il existait déjà' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  @ApiResponse({ status: 404, description: 'Événement absent ou annulé' })
  async favorite(@Param('id') id: string, @Request() req) {
    const result = await this.eventsService.addFavorite(id, req.user.id);
    return {
      success: true,
      data: result,
    };
  }

  @Delete(':id/favorite')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Retirer l\'événement des favoris' })
  @ApiResponse({ status: 200, description: 'Favori retiré, y compris s\'il était déjà absent' })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  async unfavorite(@Param('id') id: string, @Request() req) {
    const result = await this.eventsService.removeFavorite(id, req.user.id);
    return {
      success: true,
      data: result,
    };
  }

  @Post(':id/join')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Participer à un événement' })
  @ApiResponse({ status: 200, description: 'Participation réussie' })
  @ApiResponse({ status: 402, description: 'Événement payant : code payment_required, aucune participation' })
  @ApiResponse({ status: 403, description: 'L’organisateur ne peut pas rejoindre son événement' })
  @ApiResponse({ status: 409, description: 'Déjà inscrit, complet, annulé, ou déjà commencé' })
  async join(
    @Param('id') id: string,
    @Body('status') status: string = 'going',
    @Request() req,
  ) {
    const result = await this.eventsService.join(id, req.user.id, status);
    return {
      success: true,
      message: result.message,
    };
  }

  @Post(':id/payment-intent')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Créer ou réutiliser le PaymentIntent d’un billet pending' })
  @ApiResponse({ status: 200, description: 'client_secret, ephemeral_key, customer_id, publishable_key' })
  @ApiResponse({ status: 400, description: 'Gratuit, montant sous 50 centimes, ou créateur sans charges_enabled' })
  @ApiResponse({ status: 403, description: 'Le créateur ne peut pas acheter son billet' })
  @ApiResponse({ status: 404, description: 'Événement non trouvé' })
  @ApiResponse({ status: 409, description: 'Annulé, complet, billet déjà payé, ou déjà commencé' })
  @ApiResponse({ status: 503, description: 'Stripe non configuré' })
  async paymentIntent(@Param('id') id: string, @Request() req) {
    const data = await this.eventTicketsService.createPaymentIntent(id, req.user.id);
    return { success: true, data };
  }

  @Get(':id/ticket')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Billet de l’utilisateur connecté pour cet événement' })
  @ApiResponse({ status: 200, description: '{ ticket_id, status, amount_cents, currency, qr_token? }' })
  @ApiResponse({ status: 404, description: 'Aucun billet' })
  @ApiResponse({ status: 503, description: 'Jeton QR non configuré pour un billet payé' })
  async ticket(@Param('id') id: string, @Request() req) {
    const data = await this.eventTicketsService.getMine(id, req.user.id);
    return { success: true, data };
  }

  @Post(':id/check-in')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Contrôler un billet à partir de son jeton QR' })
  @ApiResponse({ status: 200, description: 'checked_in ou already_checked_in' })
  @ApiResponse({ status: 400, description: 'Jeton invalide ou expiré' })
  @ApiResponse({ status: 403, description: 'Réservé au créateur' })
  @ApiResponse({ status: 404, description: 'Billet ou événement inconnu' })
  @ApiResponse({ status: 409, description: 'Billet non payé ou remboursé' })
  @ApiResponse({ status: 503, description: 'Jeton QR non configuré' })
  async checkIn(@Param('id') id: string, @Body() dto: CheckInDto, @Request() req) {
    const data = await this.eventTicketsService.checkIn(id, req.user.id, dto.token);
    return { success: true, data };
  }

  @Delete(':id/leave')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Ne plus participer à un événement' })
  @ApiResponse({ status: 200, description: 'Sortie réussie' })
  @ApiResponse({ status: 403, description: 'Le créateur ne peut pas quitter son événement' })
  @ApiResponse({ status: 404, description: 'Non participant ou événement absent' })
  async leave(@Param('id') id: string, @Request() req) {
    const result = await this.eventsService.leave(id, req.user.id);
    return {
      success: true,
      message: result.message,
    };
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Annuler un événement. Les billets payés sont remboursés sans bloquer la réponse.' })
  @ApiResponse({ status: 200, description: 'Événement annulé' })
  @ApiResponse({ status: 403, description: 'Réservé au créateur' })
  @ApiResponse({ status: 404, description: 'Événement non trouvé' })
  @ApiResponse({ status: 409, description: 'Déjà annulé' })
  async cancel(@Param('id') id: string, @Request() req) {
    const result = await this.eventsService.cancel(id, req.user.id);
    return {
      success: true,
      message: result.message,
    };
  }

  @Get(':id/messages')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Fil de messages de l’événement' })
  @ApiResponse({ status: 200, description: 'Messages du plus ancien au plus récent' })
  @ApiResponse({ status: 403, description: 'Réservé au créateur et aux inscrits' })
  @ApiResponse({ status: 404, description: 'Événement non trouvé' })
  @ApiResponse({ status: 409, description: 'Événement annulé' })
  async listMessages(@Param('id') id: string, @Request() req) {
    return this.eventMessagesService.list(id, req.user.id);
  }

  @Post(':id/messages')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Publier un message sur l’événement' })
  @ApiResponse({ status: 201, description: 'Message créé' })
  @ApiResponse({ status: 400, description: 'Texte vide ou trop long' })
  @ApiResponse({ status: 403, description: 'Réservé au créateur et aux inscrits' })
  @ApiResponse({ status: 404, description: 'Événement non trouvé' })
  @ApiResponse({ status: 409, description: 'Événement annulé' })
  async createMessage(
    @Param('id') id: string,
    @Body() dto: CreateEventMessageDto,
    @Request() req,
  ) {
    return this.eventMessagesService.create(id, req.user.id, dto.body);
  }

  @Get(':id/participants')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Participants d\'un événement' })
  @ApiQuery({ name: 'status', required: false, description: 'Statut de participation' })
  @ApiQuery({ name: 'limit', required: false, description: 'Nombre de résultats' })
  @ApiQuery({ name: 'offset', required: false, description: 'Décalage' })
  @ApiResponse({ status: 200, description: 'Liste des participants, chacun avec user.avatar_url' })
  async getParticipants(
    @Request() req,
    @Param('id') id: string,
    @Query('status') status?: string,
    @Query('limit') limit: string = '20',
    @Query('offset') offset: string = '0',
  ) {
    const participants = await this.eventsService.getParticipants(
      id,
      status,
      parseInt(limit),
      parseInt(offset),
      req.user?.id,
    );

    return {
      success: true,
      data: participants,
    };
  }
}
