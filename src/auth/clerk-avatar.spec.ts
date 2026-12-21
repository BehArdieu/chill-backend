import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../common/prisma/prisma.service';
import { ClerkAvatarService } from '../users/clerk-avatar.service';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

describe('photo Clerk à la connexion', () => {
  const user = {
    id: 'user-1',
    email: 'ada@example.com',
    username: 'ada',
    first_name: 'Ada',
    last_name: 'Lovelace',
    is_active: true,
    clerk_id: 'user_ada',
    avatar_url: null as string | null,
  };

  function build(found: typeof user | null = user) {
    const remember = jest.fn(async () => 'https://img.clerk.com/ada.png');
    const service = new AuthService(
      { user: { findUnique: async () => found } } as unknown as PrismaService,
      {} as JwtService,
      {} as UsersService,
      { remember } as unknown as ClerkAvatarService,
    );
    return { service, remember };
  }

  it('mémorise avatar_url pour un compte Clerk déjà connu', async () => {
    const { service, remember } = build();

    await expect(service.findOrCreateFromClerk({ sub: 'user_ada' })).resolves.toMatchObject({
      id: 'user-1',
      avatar_url: 'https://img.clerk.com/ada.png',
    });
    expect(remember).toHaveBeenCalledWith(expect.objectContaining({
      clerk_id: 'user_ada',
      avatar_url: null,
    }));
  });

  it('ne résout pas la photo d’un compte inactif', async () => {
    const { service, remember } = build({ ...user, is_active: false });

    await expect(service.findOrCreateFromClerk({ sub: 'user_ada' })).resolves.toBeNull();
    expect(remember).not.toHaveBeenCalled();
  });
});
