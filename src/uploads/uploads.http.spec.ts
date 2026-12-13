import { ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PrismaService } from '../common/prisma/prisma.service';
import { StorageService } from './storage.service';
import { StorageConfiguredGuard } from './storage-configured.guard';
import { UploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';
import { MAX_IMAGE_BYTES } from './image-type';
import { ConfigService } from '@nestjs/config';

const userId = '22222222-2222-4222-8222-222222222222';
const creatorId = '33333333-3333-4333-8333-333333333333';
const eventId = '11111111-1111-4111-8111-111111111111';
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

async function appWith(options: { configured: boolean; authenticated?: boolean }) {
  const values: Record<string, string> = options.configured
    ? {
        S3_ENDPOINT: 'https://s3.example.com',
        S3_BUCKET: 'chill',
        S3_ACCESS_KEY_ID: 'k',
        S3_SECRET_ACCESS_KEY: 's',
        S3_PUBLIC_BASE_URL: 'https://cdn.example.com',
      }
    : {};
  const storage = new StorageService({ get: (key: string) => values[key] } as unknown as ConfigService);
  const put = jest.spyOn(storage, 'put').mockImplementation(async (key) => `https://cdn.example.com/${key}`);
  const prisma = {
    event: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        where.id === eventId ? { created_by: creatorId, is_active: true } : null,
      ),
    },
  };
  const moduleRef = await Test.createTestingModule({
    controllers: [UploadsController],
    providers: [
      UploadsService,
      StorageConfiguredGuard,
      { provide: StorageService, useValue: storage },
      { provide: PrismaService, useValue: prisma },
    ],
  })
    .overrideGuard(JwtAuthGuard)
    .useValue({
      canActivate: (context: ExecutionContext) => {
        if (options.authenticated === false) {
          return false;
        }
        const req = context.switchToHttp().getRequest();
        req.user = { id: req.headers['x-user'] ?? userId };
        return true;
      },
    })
    .compile();
  const app: INestApplication = moduleRef.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  return { app, put, prisma };
}

describe('POST /uploads/event-image', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('stocke un PNG valide et renvoie l’URL publique', async () => {
    const ctx = await appWith({ configured: true });
    app = ctx.app;
    const res = await request(app.getHttpServer())
      .post('/uploads/event-image')
      .attach('file', png, { filename: 'x.png', contentType: 'image/png' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.url).toMatch(new RegExp(`^https://cdn\\.example\\.com/events/users/${userId}/[0-9a-f-]{36}\\.png$`));
    expect(res.body.data).toMatchObject({ content_type: 'image/png', size: png.length });
    expect(ctx.put).toHaveBeenCalledWith(expect.stringContaining('events/users/'), expect.any(Buffer), 'image/png');
  });

  it('range le fichier sous l’événement quand l’appelant en est le créateur', async () => {
    const ctx = await appWith({ configured: true });
    app = ctx.app;
    const res = await request(app.getHttpServer())
      .post('/uploads/event-image')
      .set('x-user', creatorId)
      .field('event_id', eventId)
      .attach('file', png, { filename: 'x.png', contentType: 'image/png' });

    expect(res.status).toBe(201);
    expect(res.body.data.url).toContain(`/events/${eventId}/`);
  });

  it('refuse l’image d’un événement dont on n’est pas le créateur, ou inconnu, ou mal formé', async () => {
    const ctx = await appWith({ configured: true });
    app = ctx.app;
    const send = (id: string) =>
      request(app!.getHttpServer())
        .post('/uploads/event-image')
        .field('event_id', id)
        .attach('file', png, { filename: 'x.png', contentType: 'image/png' });

    expect((await send(eventId)).status).toBe(403);
    expect((await send('99999999-9999-4999-8999-999999999999')).status).toBe(404);
    expect((await send('pas-un-uuid')).status).toBe(400);
    expect(ctx.put).not.toHaveBeenCalled();
  });

  it('vérifie le type réel : un faux Content-Type image/png sur du HTML répond 415', async () => {
    const ctx = await appWith({ configured: true });
    app = ctx.app;
    const res = await request(app.getHttpServer())
      .post('/uploads/event-image')
      .attach('file', Buffer.from('<html><script>alert(1)</script></html>'), { filename: 'x.png', contentType: 'image/png' });

    expect(res.status).toBe(415);
    expect(ctx.put).not.toHaveBeenCalled();
  });

  it('répond 413 au-delà de 5 Mo et 400 sans fichier', async () => {
    const ctx = await appWith({ configured: true });
    app = ctx.app;
    const big = Buffer.concat([png, Buffer.alloc(MAX_IMAGE_BYTES)]);
    const tooBig = await request(app.getHttpServer())
      .post('/uploads/event-image')
      .attach('file', big, { filename: 'big.png', contentType: 'image/png' });
    const none = await request(app.getHttpServer()).post('/uploads/event-image').field('event_id', '');

    expect(tooBig.status).toBe(413);
    expect(none.status).toBe(400);
    expect(ctx.put).not.toHaveBeenCalled();
  });

  it('répond 400 « Unexpected field » quand le champ multipart ne s’appelle pas file', async () => {
    const ctx = await appWith({ configured: true });
    app = ctx.app;
    const res = await request(app.getHttpServer())
      .post('/uploads/event-image')
      .attach('image', png, { filename: 'x.png', contentType: 'image/png' });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Unexpected field');
    expect(ctx.put).not.toHaveBeenCalled();
  });

  it('répond 400 quand le Content-Type multipart n’a pas de boundary', async () => {
    const ctx = await appWith({ configured: true });
    app = ctx.app;
    const res = await request(app.getHttpServer())
      .post('/uploads/event-image')
      .set('Content-Type', 'multipart/form-data')
      .send(png);

    expect(res.status).toBe(400);
    expect(ctx.put).not.toHaveBeenCalled();
  });

  it('répond 503 storage_not_configured sans variables S3', async () => {
    const ctx = await appWith({ configured: false });
    app = ctx.app;
    const res = await request(app.getHttpServer())
      .post('/uploads/event-image')
      .attach('file', png, { filename: 'x.png', contentType: 'image/png' });

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ success: false, code: 'storage_not_configured' });
  });

  it('exige l’authentification', async () => {
    const ctx = await appWith({ configured: true, authenticated: false });
    app = ctx.app;
    const res = await request(app.getHttpServer())
      .post('/uploads/event-image')
      .attach('file', png, { filename: 'x.png', contentType: 'image/png' });

    expect(res.status).toBe(403);
    expect(ctx.put).not.toHaveBeenCalled();
  });
});
