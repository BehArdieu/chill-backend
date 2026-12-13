import { ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private readonly logger = new Logger('JwtAuthGuard');

  /** Passport avale la cause d'un 401 (jeton expiré, signature, JWKS, compte inactif) : on la journalise, jamais le jeton. */
  handleRequest<T>(err: unknown, user: T, info: unknown, context: ExecutionContext, status?: unknown): T {
    if (err || !user) {
      const request = context.switchToHttp().getRequest<{ method?: string; originalUrl?: string; url?: string }>();
      const cause = err instanceof Error ? err : info instanceof Error ? info : null;
      this.logger.warn(
        `401 ${request.method ?? '?'} ${(request.originalUrl ?? request.url ?? '').split('?')[0]} cause=${cause ? `${cause.name}: ${cause.message}` : 'utilisateur introuvable ou inactif'}`,
      );
    }
    return super.handleRequest(err, user, info, context, status as never);
  }
}
