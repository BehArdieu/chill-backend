import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { passportJwtSecret } from 'jwks-rsa';
import * as jwt from 'jsonwebtoken';
import { AuthService } from '../auth.service';

type JwtPayload = {
  id?: string;
  email?: string;
  sub?: string;
  iss?: string;
  [key: string]: unknown;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private authService: AuthService,
  ) {
    const jwtSecret = configService.get<string>('JWT_SECRET');
    const clerkIssuer = (configService.get<string>('CLERK_ISSUER') || '')
      .trim()
      .replace(/\/$/, '');

    const clerkJwksProvider = clerkIssuer
      ? passportJwtSecret({
          cache: true,
          rateLimit: true,
          jwksRequestsPerMinute: 10,
          jwksUri: `${clerkIssuer}/.well-known/jwks.json`,
        })
      : null;

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      algorithms: ['HS256', 'RS256'],
      secretOrKeyProvider: (
        request: unknown,
        rawJwtToken: string,
        done: (err: Error | null, secret?: string | Buffer) => void,
      ) => {
        try {
          const decoded = jwt.decode(rawJwtToken, { complete: true });
          const payload =
            decoded && typeof decoded === 'object' ? decoded.payload : null;
          const iss =
            payload && typeof payload === 'object' && payload !== null
              ? String((payload as JwtPayload).iss || '').replace(/\/$/, '')
              : '';

          if (clerkIssuer && clerkJwksProvider && iss === clerkIssuer) {
            return clerkJwksProvider(request, rawJwtToken, done);
          }

          if (!jwtSecret) {
            return done(new Error('JWT_SECRET is not configured'));
          }

          return done(null, jwtSecret);
        } catch (err) {
          return done(err as Error);
        }
      },
    });
  }

  async validate(payload: JwtPayload) {
    const clerkSub = payload?.sub;
    if (typeof clerkSub === 'string' && clerkSub.startsWith('user_')) {
      const user = await this.authService.findOrCreateFromClerk(payload);
      if (!user) {
        throw new UnauthorizedException();
      }
      return user;
    }

    if (!payload?.id || typeof payload.id !== 'string') {
      throw new UnauthorizedException();
    }

    const user = await this.authService.validateUser(payload.id);
    if (!user) {
      throw new UnauthorizedException();
    }
    return user;
  }
}
