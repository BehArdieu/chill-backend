import { BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { EventMessagesService } from '../events/event-messages.service';
import { EventsService } from '../events/events.service';
import { blockedUserIds } from './blocks';
import { CreateReportDto } from './dto/create-report.dto';
import { cleanReportDetails, isSelf } from './moderation';
import { ModerationService } from './moderation.service';

const me = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const eventId = '33333333-3333-4333-8333-333333333333';

function report(body: object) {
  return plainToInstance(CreateReportDto, body);
}

describe('CreateReportDto', () => {
  it('accepte une cible, un motif connu et des précisions trimées', async () => {
    const dto = report({ target_type: 'event', target_id: eventId, reason: 'spam', details: '  bizarre  ' });

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.details).toBe('bizarre');
  });

  it('accepte les identifiants UUID déjà renvoyés par l’API, y compris hors variante RFC', async () => {
    const seedIds = [
      '12345678-1234-1234-1234-123456789012',
      '11111111-1111-1111-1111-111111111111',
      'ffffffff-ffff-ffff-ffff-ffffffffffff',
    ];

    for (const target_id of seedIds) {
      expect(await validate(report({ target_type: 'event', target_id, reason: 'spam' }))).toHaveLength(0);
    }
  });

  it('rejette un type, un motif ou un identifiant inconnu, et des précisions trop longues', async () => {
    const bad = [
      { target_type: 'post', target_id: eventId, reason: 'spam' },
      { target_type: 'event', target_id: eventId, reason: 'nope' },
      { target_type: 'event', target_id: 'abc', reason: 'spam' },
      { target_type: 'event', target_id: eventId, reason: 'spam', details: 'x'.repeat(501) },
    ];

    for (const body of bad) {
      expect((await validate(report(body))).length).toBeGreaterThan(0);
    }
  });
});

describe('helpers', () => {
  it('compare les identifiants sans tenir compte de la casse', () => {
    expect(isSelf('ABC', 'abc')).toBe(true);
    expect(isSelf(me, other)).toBe(false);
  });

  it('nettoie les précisions', () => {
    expect(cleanReportDetails('   ')).toBeNull();
    expect(cleanReportDetails(undefined)).toBeNull();
    expect(cleanReportDetails(' ok ')).toBe('ok');
    expect(cleanReportDetails('y'.repeat(900))).toHaveLength(500);
  });
});

describe('ModerationService', () => {
  function build(
    options: { event?: unknown; message?: unknown; user?: unknown; mailSend?: jest.Mock } = {},
  ) {
    const prisma = {
      event: { findUnique: jest.fn(async () => options.event ?? null) },
      eventMessage: { findUnique: jest.fn(async () => options.message ?? null) },
      user: {
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
          if (where.id === me) {
            return { id: me, username: 'moi', first_name: 'Mo', last_name: 'I', is_active: true };
          }
          return options.user ?? null;
        }),
      },
      contentReport: {
        upsert: jest.fn(async () => ({ id: 'r1', status: 'open', created_at: new Date(0) })),
      },
      userBlock: {
        upsert: jest.fn(async () => ({})),
        deleteMany: jest.fn(async () => ({ count: 1 })),
        findMany: jest.fn(async () => [
          {
            created_at: new Date(0),
            blocked: { id: other, username: 'lea', first_name: 'Léa', last_name: 'D', is_active: true },
          },
          {
            created_at: new Date(0),
            blocked: { id: 'gone', username: 'x', first_name: 'U', last_name: 's', is_active: false },
          },
        ]),
      },
    };
    const mail = { send: options.mailSend ?? jest.fn(async () => true) };
    return { prisma, mail, service: new ModerationService(prisma as never, mail as never) };
  }

  it('enregistre le signalement d’un événement d’autrui', async () => {
    const { service, prisma } = build({ event: { created_by: other } });

    const result = await service.report(me, report({ target_type: 'event', target_id: eventId, reason: 'scam' }) as never);

    expect(result.status).toBe('open');
    expect(prisma.contentReport.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ reporter_id: me, target_type: 'event', target_id: eventId, reason: 'scam', details: null }),
      }),
    );
  });

  it('envoie un e-mail au support après un nouveau signalement', async () => {
    const { service, mail } = build({ event: { created_by: other } });

    await service.report(me, report({ target_type: 'event', target_id: eventId, reason: 'scam' }) as never);

    expect(mail.send).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'Nouveau signalement Lokamp — événement',
        text: expect.stringContaining(`Identifiant : ${eventId}`),
      }),
    );
    const text = (mail.send.mock.calls[0] as [{ text: string }])[0].text;
    expect(text).toContain('Type : événement');
    expect(text).toContain('Motif : scam');
    expect(text).toContain(`Signalé par : Mo I (@moi, ${me})`);
    expect(text).toContain('Date : 1970-01-01T00:00:00.000Z');
    expect(text).not.toMatch(/token|jwt|password|secret|bearer/i);
  });

  it('garde le signalement si l’e-mail échoue ou si l’envoi n’est pas configuré', async () => {
    const errorLog = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const failed = build({
      event: { created_by: other },
      mailSend: jest.fn(async () => {
        throw new Error('Invalid login');
      }),
    });

    await expect(
      failed.service.report(me, report({ target_type: 'event', target_id: eventId, reason: 'spam' }) as never),
    ).resolves.toMatchObject({ id: 'r1', status: 'open' });
    expect(failed.prisma.contentReport.upsert).toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('Échec de l’e-mail de signalement'));

    const skipped = build({
      event: { created_by: other },
      mailSend: jest.fn(async () => false),
    });
    await expect(
      skipped.service.report(me, report({ target_type: 'event', target_id: eventId, reason: 'spam' }) as never),
    ).resolves.toMatchObject({ status: 'open' });
    errorLog.mockRestore();
  });

  it('signale un message d’événement', async () => {
    const { service, prisma } = build({ message: { author_id: other } });

    await service.report(me, report({ target_type: 'event_message', target_id: eventId, reason: 'harassment' }) as never);

    expect(prisma.contentReport.upsert).toHaveBeenCalled();
  });

  it('refuse de signaler son propre contenu ou soi-même', async () => {
    const own = build({ event: { created_by: me } });
    await expect(
      own.service.report(me, report({ target_type: 'event', target_id: eventId, reason: 'spam' }) as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    const self = build({ user: { id: me } });
    await expect(
      self.service.report(me, report({ target_type: 'user', target_id: me, reason: 'spam' }) as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(self.prisma.contentReport.upsert).not.toHaveBeenCalled();
  });

  it('répond 404 pour une cible absente', async () => {
    const { service } = build();

    await expect(
      service.report(me, report({ target_type: 'event', target_id: eventId, reason: 'spam' }) as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.report(me, report({ target_type: 'user', target_id: other, reason: 'spam' }) as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('bloque un utilisateur actif, pas soi-même ni un compte supprimé', async () => {
    const ok = build({ user: { id: other, is_active: true } });
    await expect(ok.service.block(me, other)).resolves.toEqual({ blocked: true });
    expect(ok.prisma.userBlock.upsert).toHaveBeenCalled();

    await expect(ok.service.block(me, me)).rejects.toBeInstanceOf(BadRequestException);

    const gone = build({ user: { id: other, is_active: false } });
    await expect(gone.service.block(me, other)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('débloque sans erreur même si le blocage n’existait pas', async () => {
    const { service, prisma } = build();

    await expect(service.unblock(me, other)).resolves.toEqual({ blocked: false });
    expect(prisma.userBlock.deleteMany).toHaveBeenCalledWith({ where: { blocker_id: me, blocked_id: other } });
  });

  it('liste les bloqués actifs avec un nom lisible', async () => {
    const { service } = build();

    await expect(service.listBlocked(me)).resolves.toEqual([
      { id: other, name: 'Léa D', blocked_at: new Date(0) },
    ]);
  });
});

describe('blockedUserIds', () => {
  it('masque dans les deux sens, et rien pour un visiteur anonyme', async () => {
    const findMany = jest.fn(async () => [
      { blocker_id: me, blocked_id: other },
      { blocker_id: '33333333-3333-4333-8333-333333333333', blocked_id: me },
    ]);
    const prisma = { userBlock: { findMany } };

    await expect(blockedUserIds(prisma as never, me)).resolves.toEqual([
      other,
      '33333333-3333-4333-8333-333333333333',
    ]);
    await expect(blockedUserIds(prisma as never, undefined)).resolves.toEqual([]);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ blocker_id: me }, { blocked_id: me }] },
      }),
    );
  });
});

describe('fil de messages et blocage', () => {
  it('masque les messages des utilisateurs bloqués', async () => {
    const findMany = jest.fn(async () => []);
    const prisma = {
      event: { findUnique: jest.fn(async () => ({ created_by: me, is_active: true })) },
      userBlock: { findMany: jest.fn(async () => [{ blocker_id: me, blocked_id: other }]) },
      eventMessage: { findMany },
      user: { findMany: jest.fn(async () => []) },
    };
    const service = new EventMessagesService(prisma as never);

    await service.list(eventId, me);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { event_id: eventId, author_id: { notIn: [other] } },
      }),
    );
  });

  it('ne filtre rien quand personne n’est bloqué', async () => {
    const findMany = jest.fn(async () => []);
    const prisma = {
      event: { findUnique: jest.fn(async () => ({ created_by: me, is_active: true })) },
      userBlock: { findMany: jest.fn(async () => []) },
      eventMessage: { findMany },
      user: { findMany: jest.fn(async () => []) },
    };

    await new EventMessagesService(prisma as never).list(eventId, me);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { event_id: eventId } }),
    );
  });

  it('masque aussi les messages de la personne qui m’a bloqué', async () => {
    const findMany = jest.fn(async () => []);
    const prisma = {
      event: { findUnique: jest.fn(async () => ({ created_by: me, is_active: true })) },
      userBlock: { findMany: jest.fn(async () => [{ blocker_id: other, blocked_id: me }]) },
      eventMessage: { findMany },
      user: { findMany: jest.fn(async () => []) },
    };

    await new EventMessagesService(prisma as never).list(eventId, me);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { event_id: eventId, author_id: { notIn: [other] } },
      }),
    );
  });
});

describe('liste des événements et blocage', () => {
  function build(blocked: string[]) {
    const findMany = jest.fn(async () => []);
    const prisma = {
      userBlock: {
        findMany: jest.fn(async () => blocked.map((blocked_id) => ({ blocker_id: me, blocked_id }))),
      },
      event: { findMany },
      eventFavorite: { findMany: jest.fn(async () => []) },
    };
    return { findMany, service: new EventsService(prisma as never, {} as never, {} as never) };
  }

  it('exclut les événements des utilisateurs bloqués', async () => {
    const { service, findMany } = build([other]);

    await service.findAll(undefined, undefined, undefined, undefined, 20, 0, undefined, undefined, undefined, me);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ created_by: { notIn: [other] } }),
      }),
    );
  });

  it('ne restreint rien pour un visiteur anonyme', async () => {
    const { service, findMany } = build([other]);

    await service.findAll();

    const where = (findMany.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0].where;
    expect(where).not.toHaveProperty('created_by');
  });

  it('répond 404 si l’organisateur est masqué par un blocage', async () => {
    const prisma = {
      userBlock: {
        findMany: jest.fn(async () => [{ blocker_id: other, blocked_id: me }]),
      },
      event: {
        findUnique: jest.fn(async () => ({
          id: eventId,
          is_active: true,
          created_by: other,
          created_by_user: { id: other },
          participants: [],
          _count: { participants: 0 },
        })),
      },
    };
    const service = new EventsService(prisma as never, {} as never, {} as never);

    await expect(service.findOne(eventId, me)).rejects.toBeInstanceOf(NotFoundException);
  });
});
