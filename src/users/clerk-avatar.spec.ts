import { PrismaService } from '../common/prisma/prisma.service';
import { clerkAvatarUrl } from './clerk-avatar';
import { ClerkAvatarService } from './clerk-avatar.service';

const eventPhoto = 'https://cdn.example.com/events/a/photo.jpg';
const clerkPhoto = 'https://img.clerk.com/ada.png';

describe('photo Clerk', () => {
  it('retient image_url seulement si has_image est vrai et l’URL est https', () => {
    expect(clerkAvatarUrl({ has_image: true, image_url: `  ${clerkPhoto}  ` })).toBe(clerkPhoto);
    expect(clerkAvatarUrl({ has_image: false, image_url: eventPhoto })).toBeNull();
    expect(clerkAvatarUrl({ has_image: false, image_url: clerkPhoto })).toBeNull();
    expect(clerkAvatarUrl({ has_image: true, image_url: 'http://img.clerk.com/ada.png' })).toBeNull();
    expect(clerkAvatarUrl({ has_image: true, image_url: '   ' })).toBeNull();
    expect(clerkAvatarUrl({ has_image: 'true', image_url: clerkPhoto })).toBeNull();
    expect(clerkAvatarUrl(null)).toBeNull();
  });

  it('mémorise la photo Clerk et ignore l’image par défaut comme la photo d’événement', async () => {
    const update = jest.fn(async () => ({ id: 'user-1' }));
    const service = new ClerkAvatarService({ user: { update } } as unknown as PrismaService);
    const fetchMock = jest.fn(async (url: string) => ({
      ok: true,
      json: async () => (
        String(url).endsWith('user_ada')
          ? { has_image: true, image_url: clerkPhoto }
          : { has_image: false, image_url: eventPhoto }
      ),
    }));
    const previousFetch = global.fetch;
    const previousSecret = process.env.CLERK_SECRET_KEY;
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.CLERK_SECRET_KEY = 'sk_test';

    try {
      const avatars = await service.rememberAll([
        { id: 'user-1', clerk_id: 'user_ada', avatar_url: null },
        { id: 'user-1', clerk_id: 'user_ada', avatar_url: null },
        { id: 'user-2', clerk_id: 'user_plain', avatar_url: null },
        { id: 'user-3', clerk_id: null, avatar_url: null },
      ]);

      expect(avatars.get('user-1')).toBe(clerkPhoto);
      expect(avatars.get('user-2')).toBeNull();
      expect(avatars.get('user-3')).toBeNull();
      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { avatar_url: clerkPhoto },
        select: { id: true },
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.clerk.com/v1/users/user_ada',
        { headers: { Authorization: 'Bearer sk_test' } },
      );

      fetchMock.mockClear();
      await service.remember({ id: 'user-2', clerk_id: 'user_plain', avatar_url: null });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      global.fetch = previousFetch;
      if (previousSecret === undefined) {
        delete process.env.CLERK_SECRET_KEY;
      } else {
        process.env.CLERK_SECRET_KEY = previousSecret;
      }
    }
  });

  it('réutilise avatar_url déjà enregistré sans appeler Clerk', async () => {
    const update = jest.fn();
    const service = new ClerkAvatarService({ user: { update } } as unknown as PrismaService);
    const fetchMock = jest.fn();
    const previousFetch = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;

    try {
      await expect(service.remember({
        id: 'user-1',
        clerk_id: 'user_ada',
        avatar_url: clerkPhoto,
      })).resolves.toBe(clerkPhoto);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    } finally {
      global.fetch = previousFetch;
    }
  });

  it('renvoie quand même l’URL si l’utilisateur a disparu entre-temps', async () => {
    const update = jest.fn(async () => {
      const error = new Error('missing') as Error & { code: string };
      error.code = 'P2025';
      throw error;
    });
    const service = new ClerkAvatarService({ user: { update } } as unknown as PrismaService);
    const previousFetch = global.fetch;
    const previousSecret = process.env.CLERK_SECRET_KEY;
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ has_image: true, image_url: clerkPhoto }),
    })) as unknown as typeof fetch;
    process.env.CLERK_SECRET_KEY = 'sk_test';

    try {
      await expect(service.remember({
        id: 'user-1',
        clerk_id: 'user_ada',
        avatar_url: null,
      })).resolves.toBe(clerkPhoto);
    } finally {
      global.fetch = previousFetch;
      if (previousSecret === undefined) {
        delete process.env.CLERK_SECRET_KEY;
      } else {
        process.env.CLERK_SECRET_KEY = previousSecret;
      }
    }
  });
});
