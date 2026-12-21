import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { clerkAvatarUrl } from './clerk-avatar';

const MISSING_AVATAR_TTL_MS = 10 * 60 * 1000;

export type AvatarSubject = {
  id: string;
  clerk_id?: string | null;
  avatar_url?: string | null;
};

@Injectable()
export class ClerkAvatarService {
  /** clerk_id sans photo : évite de rappeler Clerk à chaque lecture. */
  private readonly missingUntil = new Map<string, number>();

  constructor(private readonly prisma: PrismaService) {}

  async remember(user: AvatarSubject): Promise<string | null> {
    const stored = user.avatar_url?.trim() || null;
    if (stored) {
      return stored;
    }

    const clerkId = user.clerk_id?.trim() || null;
    if (!clerkId) {
      return null;
    }

    const url = await this.resolve(clerkId);
    if (!url) {
      return null;
    }

    try {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { avatar_url: url },
        select: { id: true },
      });
    } catch (error) {
      if (error?.code !== 'P2025') {
        console.error('avatar_url non mémorisé');
      }
    }

    return url;
  }

  async rememberAll(users: Array<AvatarSubject | null | undefined>): Promise<Map<string, string | null>> {
    const unique = new Map<string, AvatarSubject>();
    for (const user of users) {
      if (!user?.id) {
        continue;
      }
      const previous = unique.get(user.id);
      if (!previous || (!previous.avatar_url && user.avatar_url)) {
        unique.set(user.id, user);
      }
    }

    const entries = await Promise.all(
      [...unique.values()].map(async (user) => [user.id, await this.remember(user)] as const),
    );
    return new Map(entries);
  }

  private async resolve(clerkId: string): Promise<string | null> {
    const cachedUntil = this.missingUntil.get(clerkId);
    if (cachedUntil && cachedUntil > Date.now()) {
      return null;
    }
    if (cachedUntil) {
      this.missingUntil.delete(clerkId);
    }

    const secret = process.env.CLERK_SECRET_KEY?.trim();
    if (!secret) {
      return null;
    }

    try {
      const response = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(clerkId)}`, {
        headers: { Authorization: `Bearer ${secret}` },
      });
      if (!response.ok) {
        this.missingUntil.set(clerkId, Date.now() + MISSING_AVATAR_TTL_MS);
        return null;
      }

      const url = clerkAvatarUrl(await response.json());
      if (!url) {
        this.missingUntil.set(clerkId, Date.now() + MISSING_AVATAR_TTL_MS);
        return null;
      }

      this.missingUntil.delete(clerkId);
      return url;
    } catch {
      return null;
    }
  }
}
