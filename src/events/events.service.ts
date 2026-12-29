import { BadRequestException, Injectable, NotFoundException, ConflictException, ForbiddenException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { cancellationPush, cancellationRecipients } from './event-cancel';
import { isEventOrganizer, joinConflict, maxParticipantsFits, participantName, spotsLeft } from './event-capacity';
import { eventAlreadyStarted, isEventStarted } from './event-past';
import { eventsInFavoriteOrder, withIsFavorite } from './event-favorite';
import { EVENT_CURRENCY, isPriceChange, joinRequiresPayment, paidEventNeedsOnboarding } from './event-price';
import { paymentRequired } from '../stripe/ticket-payment.errors';
import { stripeOnboardingRequired } from '../stripe/stripe-connect.errors';
import { StripeConnectService } from '../stripe/stripe-connect.service';
import { NearbyQuery, toNearbyEvent } from './nearby-query';
import { eventCategoryForCreate, passionsForList } from '../common/passion-slugs';
import { creatorJoinPush, sendExpoPush } from '../notifications/expo-push';
import { INBOX_TYPES, saveInboxNotification } from '../notifications/inbox';
import { TicketRefundService } from './ticket-refund.service';
import { blockedUserIds, isHiddenPair } from '../moderation/blocks';
import { ClerkAvatarService, AvatarSubject } from '../users/clerk-avatar.service';

function withParticipantCount<T extends { _count: { participants: number } }>(event: T) {
  return {
    ...event,
    participants_count: event._count.participants,
  };
}

const eventListSelect = {
  id: true,
  title: true,
  description: true,
  category: true,
  passion: true,
  start_date: true,
  end_date: true,
  address: true,
  max_participants: true,
  price_cents: true,
  currency: true,
  image_url: true,
  video_url: true,
  is_public: true,
  is_active: true,
  created_by: true,
  community_id: true,
  created_at: true,
  updated_at: true,
  community: {
    select: {
      id: true,
      name: true,
      avatar_url: true,
    },
  },
  created_by_user: {
    select: {
      id: true,
      username: true,
      first_name: true,
      last_name: true,
      avatar_url: true,
      clerk_id: true,
    },
  },
  _count: {
    select: { participants: true },
  },
} as const;

const participantUserSelect = {
  id: true,
  username: true,
  first_name: true,
  last_name: true,
  avatar_url: true,
  clerk_id: true,
} as const;

@Injectable()
export class EventsService {
  constructor(
    private prisma: PrismaService,
    private stripeConnect: StripeConnectService,
    private ticketRefunds: TicketRefundService,
    @Optional() private clerkAvatars?: ClerkAvatarService,
  ) {}

  async findAll(
    category?: string,
    community_id?: string,
    start_date?: string,
    end_date?: string,
    limit: number = 20,
    offset: number = 0,
    search?: string,
    passions?: string[],
    nearby?: NearbyQuery,
    userId?: string,
  ) {
    const listedPassions = passionsForList(passions, category);
    if (listedPassions && listedPassions.length === 0) {
      return [];
    }

    if (nearby) {
      return this.findNearby(
        community_id,
        start_date,
        end_date,
        limit,
        offset,
        search,
        listedPassions,
        nearby,
        userId,
      );
    }

    const where: any = {
      is_active: true,
      is_public: true,
    };

    const blocked = await blockedUserIds(this.prisma, userId);
    if (blocked.length > 0) {
      where.created_by = { notIn: blocked };
    }

    if (listedPassions) {
      where.passion = { in: listedPassions };
    }

    if (community_id) {
      where.community_id = community_id;
    }

    if (start_date) {
      where.start_date = { gte: new Date(start_date) };
    }

    if (end_date) {
      where.end_date = { lte: new Date(end_date) };
    }

    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const events = await this.prisma.event.findMany({
      where,
      select: eventListSelect,
      take: limit,
      skip: offset,
      orderBy: { start_date: 'asc' },
    });

    return this.withOrganizerAvatars(
      await this.withFavorites(userId, events.map(withParticipantCount)),
    );
  }

  private async findNearby(
    communityId: string | undefined,
    startDate: string | undefined,
    endDate: string | undefined,
    limit: number,
    offset: number,
    search: string | undefined,
    passions: string[] | undefined,
    nearby: NearbyQuery,
    userId?: string,
  ) {
    const point = Prisma.sql`ST_SetSRID(ST_MakePoint(${nearby.lng}, ${nearby.lat}), 4326)::geography`;
    const where: Prisma.Sql[] = [
      Prisma.sql`e."is_active" = true`,
      Prisma.sql`e."is_public" = true`,
      Prisma.sql`e."location" IS NOT NULL`,
      Prisma.sql`ST_DWithin(e."location"::geography, ${point}, ${nearby.radiusKm * 1000})`,
    ];

    const blocked = await blockedUserIds(this.prisma, userId);
    if (blocked.length > 0) {
      where.push(Prisma.sql`e."created_by"::text NOT IN (${Prisma.join(blocked)})`);
    }

    if (communityId) {
      where.push(Prisma.sql`e."community_id"::text = ${communityId}`);
    }
    if (startDate) {
      where.push(Prisma.sql`e."start_date" >= ${new Date(startDate)}`);
    }
    if (endDate) {
      where.push(Prisma.sql`e."end_date" <= ${new Date(endDate)}`);
    }
    if (search) {
      const pattern = `%${search.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
      where.push(Prisma.sql`(e."title" ILIKE ${pattern} ESCAPE '\\' OR e."description" ILIKE ${pattern} ESCAPE '\\')`);
    }
    if (passions) {
      where.push(Prisma.sql`e."passion" IN (${Prisma.join(passions)})`);
    }

    const take = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 20;
    const skip = Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0;

    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        e."id"::text AS id,
        e."title" AS title,
        e."description" AS description,
        e."category" AS category,
        e."passion" AS passion,
        e."start_date" AS start_date,
        e."end_date" AS end_date,
        e."address" AS address,
        e."max_participants" AS max_participants,
        e."price_cents" AS price_cents,
        e."currency" AS currency,
        e."image_url" AS image_url,
        e."video_url" AS video_url,
        e."is_public" AS is_public,
        e."is_active" AS is_active,
        e."created_by"::text AS created_by,
        e."community_id"::text AS community_id,
        e."created_at" AS created_at,
        e."updated_at" AS updated_at,
        c."id"::text AS community_rel_id,
        c."name" AS community_name,
        c."avatar_url" AS community_avatar_url,
        u."id"::text AS creator_id,
        u."username" AS creator_username,
        u."first_name" AS creator_first_name,
        u."last_name" AS creator_last_name,
        u."avatar_url" AS creator_avatar_url,
        u."clerk_id" AS creator_clerk_id,
        (
          SELECT COUNT(*)::int
          FROM "event_participants" p
          WHERE p."event_id"::text = e."id"::text
        ) AS participants_count,
        (ST_Distance(e."location"::geography, ${point}) / 1000.0)::float8 AS distance_km
      FROM "events" e
      LEFT JOIN "users" u ON u."id"::text = e."created_by"::text
      LEFT JOIN "communities" c ON c."id"::text = e."community_id"::text
      WHERE ${Prisma.join(where, ' AND ')}
      ORDER BY distance_km ASC, e."start_date" ASC
      LIMIT ${take}
      OFFSET ${skip}
    `;

    return this.withOrganizerAvatars(await this.withFavorites(userId, rows.map((row) => {
      const participantsCount = Number(row.participants_count);
      const event = {
        id: String(row.id),
        title: row.title,
        description: row.description,
        category: row.category,
        passion: row.passion,
        start_date: row.start_date,
        end_date: row.end_date,
        address: row.address,
        max_participants: row.max_participants,
        price_cents: row.price_cents,
        currency: row.currency,
        image_url: row.image_url ?? null,
        video_url: row.video_url ?? null,
        is_public: row.is_public,
        is_active: row.is_active,
        created_by: row.created_by,
        community_id: row.community_id,
        created_at: row.created_at,
        updated_at: row.updated_at,
        community: row.community_rel_id
          ? {
              id: row.community_rel_id,
              name: row.community_name,
              avatar_url: row.community_avatar_url,
            }
          : null,
        created_by_user: row.creator_id
          ? {
              id: String(row.creator_id),
              username: row.creator_username as string,
              first_name: row.creator_first_name as string,
              last_name: row.creator_last_name as string,
              avatar_url: (row.creator_avatar_url as string | null) ?? null,
              clerk_id: (row.creator_clerk_id as string | null) ?? null,
            }
          : null,
        _count: { participants: participantsCount },
        participants_count: participantsCount,
      };
      return toNearbyEvent(event, row.distance_km as number | string);
    })));
  }

  async findOne(id: string, userId?: string) {
    const event = await this.prisma.event.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        description: true,
        category: true,
        passion: true,
        start_date: true,
        end_date: true,
        address: true,
        max_participants: true,
        price_cents: true,
        currency: true,
        image_url: true,
        video_url: true,
        is_public: true,
        is_active: true,
        created_by: true,
        community_id: true,
        created_at: true,
        updated_at: true,
        community: {
          select: {
            id: true,
            name: true,
            avatar_url: true,
          },
        },
        created_by_user: {
          select: participantUserSelect,
        },
        _count: {
          select: { participants: true },
        },
        participants: {
          select: {
            user: {
              select: participantUserSelect,
            },
          },
          orderBy: { joined_at: 'desc' },
        },
      },
    });

    if (!event || !event.is_active) {
      throw new NotFoundException('Événement non trouvé');
    }
    if (await isHiddenPair(this.prisma, userId, event.created_by)) {
      throw new NotFoundException('Événement non trouvé');
    }

    const hidden = new Set(await blockedUserIds(this.prisma, userId));
    const visibleParticipants = event.participants.filter(
      (participant) => !hidden.has(participant.user.id),
    );

    const [presentedList, avatars] = await Promise.all([
      this.withFavorites(userId, [withParticipantCount(event)]),
      this.avatarMap([
        event.created_by_user,
        ...visibleParticipants.map((participant) => participant.user),
      ]),
    ]);
    const presented = presentedList[0];
    return {
      ...this.applyOrganizer(presented, avatars),
      participants: visibleParticipants.map((participant) => ({
        id: participant.user.id,
        name: participantName(participant.user),
        avatar_url: this.avatarFor(participant.user, avatars),
      })),
      spots_left: spotsLeft(presented.participants_count, event.max_participants),
    };
  }

  async updateByCreator(id: string, userId: string, dto: UpdateEventDto) {
    if (
      dto.start_date === undefined
      && dto.address === undefined
      && dto.max_participants === undefined
      && dto.price_cents === undefined
      && dto.currency === undefined
      && dto.image_url === undefined
      && dto.video_url === undefined
    ) {
      throw new BadRequestException('Au moins un champ parmi start_date, address, max_participants, price_cents, currency, image_url et video_url');
    }

    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          created_by: string | null;
          is_active: boolean;
          price_cents: number;
          currency: string;
        }>
      >`
        SELECT "id"::text AS id, "created_by"::text AS created_by, "is_active",
               "price_cents", "currency"
        FROM "events"
        WHERE "id"::text = ${id}
        FOR UPDATE
      `;
      const event = locked[0];
      if (!event || !event.is_active) {
        throw new NotFoundException('Événement non trouvé');
      }
      if (!isEventOrganizer(event.created_by, userId)) {
        throw new ForbiddenException('Seul le créateur peut modifier cet événement');
      }

      const priceTouched = dto.price_cents !== undefined || dto.currency !== undefined;
      if (dto.max_participants !== undefined || priceTouched) {
        const participantsCount = await tx.eventParticipant.count({
          where: { event_id: id },
        });
        if (dto.max_participants !== undefined && !maxParticipantsFits(dto.max_participants, participantsCount)) {
          throw new BadRequestException('max_participants est inférieur au nombre d\'inscrits');
        }
        if (priceTouched && participantsCount > 0 && isPriceChange(event, dto)) {
          throw new BadRequestException('Le prix ne peut plus changer : des participants sont déjà inscrits');
        }
      }

      if (priceTouched) {
        const nextPrice = dto.price_cents !== undefined ? dto.price_cents : event.price_cents;
        if (paidEventNeedsOnboarding(nextPrice, await this.stripeConnect.chargesEnabled(userId))) {
          throw stripeOnboardingRequired();
        }
      }

      // Ne pas renvoyer la ligne entière : `location` est une géométrie
      // PostGIS, mappée en String. La relire fait tomber Prisma en 500.
      // Les autres requêtes (liste, détail, création) ne la sélectionnent pas.
      await tx.event.update({
        where: { id },
        data: {
          ...(dto.start_date !== undefined ? { start_date: new Date(dto.start_date) } : {}),
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(dto.max_participants !== undefined ? { max_participants: dto.max_participants } : {}),
          ...(dto.price_cents !== undefined ? { price_cents: dto.price_cents } : {}),
          ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
          ...(dto.image_url !== undefined ? { image_url: dto.image_url } : {}),
          ...(dto.video_url !== undefined ? { video_url: dto.video_url } : {}),
        },
        select: { id: true },
      });
    });

    return this.findOne(id, userId);
  }

  async create(createEventDto: CreateEventDto, userId: string) {
    const {
      title,
      description,
      category,
      passion,
      start_date,
      end_date,
      address,
      max_participants,
      price_cents = 0,
      currency = EVENT_CURRENCY,
      image_url,
      video_url,
      community_id,
      is_public = true,
    } = createEventDto;

    if (paidEventNeedsOnboarding(price_cents, await this.stripeConnect.chargesEnabled(userId))) {
      throw stripeOnboardingRequired();
    }

    const event = await this.prisma.event.create({
      data: {
        title,
        description,
        category: eventCategoryForCreate(passion, category),
        passion,
        start_date: new Date(start_date),
        end_date: end_date ? new Date(end_date) : null,
        address,
        max_participants,
        price_cents,
        currency,
        image_url: image_url ?? null,
        video_url: video_url ?? null,
        is_public,
        created_by: userId,
        community_id,
      },
      select: {
        id: true,
        title: true,
        description: true,
        category: true,
        passion: true,
        start_date: true,
        end_date: true,
        address: true,
        max_participants: true,
        price_cents: true,
        currency: true,
        image_url: true,
        video_url: true,
        is_public: true,
        is_active: true,
        created_by: true,
        community_id: true,
        created_at: true,
        updated_at: true,
        community: {
          select: {
            id: true,
            name: true,
            avatar_url: true,
          },
        },
        created_by_user: {
          select: participantUserSelect,
        },
        _count: {
          select: { participants: true },
        },
      },
    });

    const [presented] = await this.withOrganizerAvatars([withParticipantCount(event)]);
    return presented;
  }

  async join(id: string, userId: string, status: string = 'going') {
    const joined = await this.prisma.$transaction(async (tx) => {
      // La base Supabase stocke events.id en uuid, alors que Prisma lie le
      // paramètre en text. `uuid = text` lève 42883 et le join répond 500.
      // Comparer en text couvre aussi un id text créé par les migrations.
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          created_by: string | null;
          max_participants: number | null;
          is_active: boolean;
          price_cents: number;
          start_date: Date | string;
        }>
      >`
        SELECT "id"::text AS id, "created_by"::text AS created_by, "max_participants", "is_active",
               "price_cents", "start_date"
        FROM "events"
        WHERE "id"::text = ${id}
        FOR UPDATE
      `;
      const event = locked[0];
      if (!event) {
        throw new NotFoundException('Événement non trouvé');
      }
      if (isEventOrganizer(event.created_by, userId)) {
        throw new ForbiddenException('Vous ne pouvez pas rejoindre un événement que vous organisez');
      }
      if (await isHiddenPair(this.prisma, userId, event.created_by)) {
        throw new NotFoundException('Événement non trouvé');
      }
      if (!event.is_active) {
        throw new ConflictException('Événement annulé');
      }
      if (isEventStarted(event.start_date)) {
        throw eventAlreadyStarted();
      }
      if (joinRequiresPayment(event.price_cents)) {
        throw paymentRequired();
      }

      const existingParticipant = await tx.eventParticipant.findUnique({
        where: {
          event_id_user_id: {
            event_id: id,
            user_id: userId,
          },
        },
      });
      const participantsCount = await tx.eventParticipant.count({
        where: { event_id: id },
      });
      const conflict = joinConflict(
        Boolean(existingParticipant),
        participantsCount,
        event.max_participants,
      );
      if (conflict === 'already') {
        throw new ConflictException('Déjà inscrit à cet événement');
      }
      if (conflict === 'full') {
        throw new ConflictException('Événement complet');
      }

      await tx.eventParticipant.create({
        data: {
          event_id: id,
          user_id: userId,
          status: status || 'going',
        },
      });

      return { message: 'Vous participez maintenant à cet événement' };
    });

    await this.notifyCreatorOfJoin(id, userId);
    return joined;
  }

  private async notifyCreatorOfJoin(eventId: string, userId: string) {
    try {
      const [event, joiner] = await Promise.all([
        this.prisma.event.findUnique({
          where: { id: eventId },
          select: {
            title: true,
            created_by: true,
            created_by_user: { select: { expo_push_token: true } },
          },
        }),
        this.prisma.user.findUnique({
          where: { id: userId },
          select: { username: true, first_name: true, last_name: true },
        }),
      ]);
      if (!event || !joiner) {
        return;
      }

      const message = creatorJoinPush({
        creatorId: event.created_by,
        creatorToken: event.created_by_user.expo_push_token,
        joinerId: userId,
        joiner,
        eventTitle: event.title,
      });
      if (!message) {
        return;
      }

      await saveInboxNotification(this.prisma, {
        userId: event.created_by,
        type: INBOX_TYPES.join,
        title: message.title,
        body: message.body,
        eventId,
      });
      await sendExpoPush(message);
    } catch {
      // Le join est déjà validé. L'absence de token ou une erreur Expo
      // ne change pas la réponse 200.
      console.error('Notification Expo non envoyée');
    }
  }

  async leave(id: string, userId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id },
      select: { created_by: true },
    });
    if (!event) {
      throw new NotFoundException('Événement non trouvé');
    }
    if (isEventOrganizer(event.created_by, userId)) {
      throw new ForbiddenException('Le créateur ne peut pas quitter son événement');
    }

    const participant = await this.prisma.eventParticipant.findUnique({
      where: {
        event_id_user_id: {
          event_id: id,
          user_id: userId,
        },
      },
    });

    if (!participant) {
      throw new NotFoundException('Vous ne participez pas à cet événement');
    }

    await this.prisma.eventParticipant.delete({
      where: {
        event_id_user_id: {
          event_id: id,
          user_id: userId,
        },
      },
    });

    return { message: 'Vous ne participez plus à cet événement' };
  }

  async cancel(id: string, userId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id },
      select: { title: true, created_by: true, is_active: true, price_cents: true },
    });
    if (!event) {
      throw new NotFoundException('Événement non trouvé');
    }
    if (!isEventOrganizer(event.created_by, userId)) {
      throw new ForbiddenException('Seul le créateur peut annuler cet événement');
    }
    if (!event.is_active) {
      throw new ConflictException('Événement déjà annulé');
    }

    const updated = await this.prisma.event.updateMany({
      where: { id, is_active: true },
      data: { is_active: false },
    });
    if (updated.count === 0) {
      throw new ConflictException('Événement déjà annulé');
    }

    await this.notifyCancellation(id, event.created_by, event.title, event.price_cents > 0);
    // Stripe peut échouer ou tarder : la réponse HTTP ne l’attend pas.
    // La reprise refait le passage au démarrage, chaque minute, et à la lecture du billet.
    void this.ticketRefunds.recover();
    return { message: 'Événement annulé' };
  }

  private async notifyCancellation(eventId: string, creatorId: string, eventTitle: string, refund: boolean) {
    try {
      const participants = await this.prisma.eventParticipant.findMany({
        where: { event_id: eventId },
        select: { user: { select: { id: true, expo_push_token: true } } },
      });
      const recipients = cancellationRecipients({
        creatorId,
        participants: participants.flatMap((participant) => (participant.user ? [participant.user] : [])),
      });

      await Promise.all(
        recipients.map(async (recipient) => {
          const push = cancellationPush(recipient.token, eventTitle, refund);
          await saveInboxNotification(this.prisma, {
            userId: recipient.id,
            type: INBOX_TYPES.cancelled,
            title: push.title,
            body: push.body,
            eventId,
          });
          try {
            await sendExpoPush(push);
          } catch {
            console.error('Notification Expo non envoyée');
          }
        }),
      );
    } catch {
      console.error('Notification Expo non envoyée');
    }
  }

  async getParticipants(
    id: string,
    status?: string,
    limit: number = 20,
    offset: number = 0,
    userId?: string,
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id },
      select: { is_active: true, created_by: true },
    });
    if (!event || !event.is_active) {
      throw new NotFoundException('Événement non trouvé');
    }
    if (await isHiddenPair(this.prisma, userId, event.created_by)) {
      throw new NotFoundException('Événement non trouvé');
    }

    const hidden = await blockedUserIds(this.prisma, userId);
    const where: any = { event_id: id };
    if (status) {
      where.status = status;
    }
    if (hidden.length > 0) {
      where.user_id = { notIn: hidden };
    }

    const participants = await this.prisma.eventParticipant.findMany({
      where,
      include: {
        user: {
          select: participantUserSelect,
        },
      },
      take: limit,
      skip: offset,
      orderBy: { joined_at: 'desc' },
    });

    const avatars = await this.avatarMap(participants.map((participant) => participant.user));
    return participants.map((participant) => ({
      ...participant,
      user: this.presentUser(participant.user, avatars),
    }));
  }

  async listFavorites(userId: string) {
    const favorites = await this.prisma.$queryRaw<Array<{ event_id: string }>>`
      SELECT "event_id"::text AS event_id
      FROM "event_favorites"
      WHERE "user_id"::text = ${userId}
      ORDER BY "created_at" DESC
    `;
    if (favorites.length === 0) {
      return [];
    }

    const blocked = await blockedUserIds(this.prisma, userId);
    const events = await this.prisma.event.findMany({
      where: {
        id: { in: favorites.map((favorite) => favorite.event_id) },
        is_active: true,
        ...(blocked.length > 0 ? { created_by: { notIn: blocked } } : {}),
      },
      select: eventListSelect,
    });

    return this.withOrganizerAvatars(eventsInFavoriteOrder(
      favorites.map((favorite) => favorite.event_id),
      events.map(withParticipantCount),
    ));
  }

  async addFavorite(eventId: string, userId: string) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; is_active: boolean }>>`
      SELECT "id"::text AS id, "is_active"
      FROM "events"
      WHERE "id"::text = ${eventId}
    `;
    const event = rows[0];
    if (!event || !event.is_active) {
      throw new NotFoundException('Événement non trouvé');
    }

    await this.prisma.$executeRaw`
      INSERT INTO "event_favorites" ("user_id", "event_id")
      VALUES (CAST(${userId} AS uuid), CAST(${event.id} AS uuid))
      ON CONFLICT ("user_id", "event_id") DO NOTHING
    `;

    return { event_id: event.id, is_favorite: true };
  }

  async removeFavorite(eventId: string, userId: string) {
    await this.prisma.$executeRaw`
      DELETE FROM "event_favorites"
      WHERE "user_id"::text = ${userId}
        AND "event_id"::text = ${eventId}
    `;
    return { event_id: eventId, is_favorite: false };
  }

  private async avatarMap(users: Array<AvatarSubject | null | undefined>): Promise<Map<string, string | null>> {
    const present = users.filter((user): user is AvatarSubject => Boolean(user?.id));
    if (!this.clerkAvatars) {
      return new Map(present.map((user) => [user.id, user.avatar_url?.trim() || null]));
    }
    return this.clerkAvatars.rememberAll(present);
  }

  private avatarFor(user: AvatarSubject, avatars: Map<string, string | null>): string | null {
    if (avatars.has(user.id)) {
      return avatars.get(user.id) ?? null;
    }
    return user.avatar_url?.trim() || null;
  }

  private presentUser<T extends AvatarSubject>(user: T, avatars: Map<string, string | null>): Omit<T, 'clerk_id'> {
    const { clerk_id: _clerkId, ...rest } = user;
    return {
      ...rest,
      avatar_url: this.avatarFor(user, avatars),
    };
  }

  private applyOrganizer<T extends { created_by_user?: AvatarSubject | null }>(
    event: T,
    avatars: Map<string, string | null>,
  ): T {
    if (!event.created_by_user) {
      return event;
    }
    return {
      ...event,
      created_by_user: this.presentUser(event.created_by_user, avatars),
    };
  }

  private async withOrganizerAvatars<T extends { created_by_user?: AvatarSubject | null }>(events: T[]): Promise<T[]> {
    const avatars = await this.avatarMap(events.map((event) => event.created_by_user));
    return events.map((event) => this.applyOrganizer(event, avatars));
  }

  private async withFavorites<T extends { id: string }>(userId: string | undefined, events: T[]) {
    if (!userId || events.length === 0) {
      return withIsFavorite(events, []);
    }

    const rows = await this.prisma.$queryRaw<Array<{ event_id: string }>>`
      SELECT "event_id"::text AS event_id
      FROM "event_favorites"
      WHERE "user_id"::text = ${userId}
        AND "event_id"::text IN (${Prisma.join(events.map((event) => event.id))})
    `;
    return withIsFavorite(events, rows.map((row) => row.event_id));
  }
}
