import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { ClerkAvatarService } from './clerk-avatar.service';
import { UsersService } from './users.service';

const clerkPhoto = 'https://img.clerk.com/ada.png';

function service(row: Record<string, unknown> | null, remember: jest.Mock) {
  const findUnique = jest.fn(async () => row);
  return {
    findUnique,
    users: new UsersService(
      { user: { findUnique } } as unknown as PrismaService,
      { remember } as unknown as ClerkAvatarService,
    ),
  };
}

describe('GET /users/:id', () => {
  const row = {
    id: 'user-1',
    username: 'ada',
    first_name: 'Ada',
    last_name: 'Lovelace',
    passions: ['art'],
    avatar_url: null,
    clerk_id: 'user_ada',
    is_active: true,
  };

  it('renvoie la photo Clerk mémorisée, sans identifiant Clerk', async () => {
    const remember = jest.fn(async () => clerkPhoto);
    const { users, findUnique } = service(row, remember);

    await expect(users.findById('user-1')).resolves.toEqual({
      id: 'user-1',
      name: 'Ada Lovelace',
      avatar_url: clerkPhoto,
      passions: ['art'],
    });

    expect(remember).toHaveBeenCalledWith(row);
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ avatar_url: true, clerk_id: true }),
    }));
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.not.objectContaining({ email: true, password: true }),
    }));
  });

  it('laisse avatar_url nul quand Clerk n’a pas de photo', async () => {
    const remember = jest.fn(async () => null);
    const { users } = service(row, remember);

    await expect(users.findById('user-1')).resolves.toMatchObject({ avatar_url: null });
  });

  it('répond 404 sans interroger Clerk', async () => {
    const remember = jest.fn();
    const { users } = service(null, remember);

    await expect(users.findById('missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(remember).not.toHaveBeenCalled();
  });
});
