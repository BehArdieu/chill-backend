import { ExecutionContext, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';

function context() {
  return {
    switchToHttp: () => ({ getRequest: () => ({ method: 'POST', originalUrl: '/uploads/event-image?a=1' }) }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard', () => {
  afterEach(() => jest.restoreAllMocks());

  it('journalise la cause d’un 401 Passport sans jeton, puis lève 401', () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const guard = new JwtAuthGuard();

    expect(() => guard.handleRequest(null, false, new Error('jwt expired'), context())).toThrow(UnauthorizedException);
    expect(warn).toHaveBeenCalledWith('401 POST /uploads/event-image cause=Error: jwt expired');

    expect(() => guard.handleRequest(null, false, undefined, context())).toThrow(UnauthorizedException);
    expect(warn).toHaveBeenLastCalledWith('401 POST /uploads/event-image cause=utilisateur introuvable ou inactif');
  });

  it('ne logge rien quand l’utilisateur est authentifié', () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const user = { id: 'u1' };

    expect(new JwtAuthGuard().handleRequest(null, user, undefined, context())).toBe(user);
    expect(warn).not.toHaveBeenCalled();
  });
});
