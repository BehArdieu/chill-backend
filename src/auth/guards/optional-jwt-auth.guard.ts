import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/** GET public : un JWT valide remplit req.user, son absence laisse la requête anonyme. */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ headers?: { authorization?: string } }>();
    if (!request.headers?.authorization) {
      return true;
    }

    try {
      const result = await super.canActivate(context);
      return result instanceof Promise ? await result : Boolean(result);
    } catch {
      return true;
    }
  }

  handleRequest<T>(err: unknown, user: T): T | null {
    if (err || !user) {
      return null;
    }
    return user;
  }
}
