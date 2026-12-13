import { ExecutionContext, Global, INestApplication, Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PrismaService } from '../common/prisma/prisma.service';
import { UploadsModule } from './uploads.module';

@Global()
@Module({ providers: [{ provide: PrismaService, useValue: {} }], exports: [PrismaService] })
class StubPrismaModule {}

describe('UploadsModule : journal branché sur les vraies routes', () => {
  let app: INestApplication;
  let lines: string[];
  let allowed = true;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), StubPrismaModule, UploadsModule],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          context.switchToHttp().getRequest().user = { id: 'user-7' };
          return allowed;
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    lines = [];
    allowed = true;
    for (const level of ['log', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((message: unknown) => {
        lines.push(String(message));
      });
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('logge l’arrivée et le 503 (variables S3 absentes) avec le code', async () => {
    await request(app.getHttpServer())
      .post('/uploads/event-image')
      .set('Authorization', 'Bearer secret-token')
      .attach('file', Buffer.from([0x89, 0x50]), { filename: 'a.png', contentType: 'image/png' })
      .expect(503);

    expect(lines[0]).toMatch(/^upload reçu POST \/uploads\/event-image auth=present content-type=multipart\/form-data boundary=oui size=\d+/);
    expect(lines[1]).toMatch(/^upload POST \/uploads\/event-image user=user-7 status=503 .*error=storage_not_configured/);
    expect(lines.join('\n')).not.toContain('secret-token');
  });

  it('logge aussi un refus du guard et une route /uploads inconnue', async () => {
    allowed = false;
    await request(app.getHttpServer()).post('/uploads/event-image').expect(403);
    await request(app.getHttpServer()).post('/uploads/event-images').expect(404);

    expect(lines.some((line) => line.includes('status=403') && line.includes('auth=absent'))).toBe(true);
    expect(lines.some((line) => line.startsWith('upload reçu POST /uploads/event-images'))).toBe(true);
    expect(lines.some((line) => line.includes('/uploads/event-images user=- status=404'))).toBe(true);
  });
});
