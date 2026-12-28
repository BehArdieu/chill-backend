import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { ClerkAvatarService } from './clerk-avatar.service';
import { toMyEvent } from './my-event';
import { publicProfileSelect, toPublicProfile } from './public-profile';
import { isHiddenPair } from '../moderation/blocks';

const profileSelect = {
  id: true,
  email: true,
  username: true,
  first_name: true,
  last_name: true,
  is_active: true,
  passions: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private clerkAvatars: ClerkAvatarService,
  ) {}

  async findById(id: string, viewerId?: string) {
    if (await isHiddenPair(this.prisma, viewerId, id)) {
      throw new NotFoundException('Utilisateur non trouvé');
    }

    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...publicProfileSelect,
        clerk_id: true,
        is_active: true,
      },
    });

    if (!user || !user.is_active) {
      throw new NotFoundException('Utilisateur non trouvé');
    }

    const avatar_url = await this.clerkAvatars.remember(user);
    return toPublicProfile({ ...user, avatar_url });
  }

  async update(id: string, updateUserDto: UpdateUserDto, currentUserId: string) {
    // Check if user is updating their own profile
    if (id !== currentUserId) {
      throw new ForbiddenException('Non autorisé à modifier ce profil');
    }

    const updatedUser = await this.prisma.user.update({
      where: { id },
      data: updateUserDto,
      select: {
        id: true,
        email: true,
        username: true,
        first_name: true,
        last_name: true,
        avatar_url: true,
        bio: true,
        interests: true,
        updated_at: true,
      },
    });

    return updatedUser;
  }

  async replacePushToken(userId: string, token: string) {
    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: { expo_push_token: token },
        select: { id: true },
      });
    } catch (error) {
      if (error?.code === 'P2025') {
        throw new NotFoundException('Utilisateur non trouvé');
      }
      throw error;
    }
  }

  async replacePassions(userId: string, passions: string[]) {
    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data: { passions },
        select: profileSelect,
      });
    } catch (error) {
      if (error?.code === 'P2025') {
        throw new NotFoundException('Utilisateur non trouvé');
      }
      throw error;
    }
  }

  async search(query: string, limit: number = 10, offset: number = 0) {
    const users = await this.prisma.user.findMany({
      where: {
        AND: [
          { is_active: true },
          {
            OR: [
              { username: { contains: query, mode: 'insensitive' } },
              { first_name: { contains: query, mode: 'insensitive' } },
              { last_name: { contains: query, mode: 'insensitive' } },
            ],
          },
        ],
      },
      select: {
        id: true,
        username: true,
        first_name: true,
        last_name: true,
        avatar_url: true,
        bio: true,
        interests: true,
      },
      take: limit,
      skip: offset,
      orderBy: { created_at: 'desc' },
    });

    return users;
  }

  async getUserCommunities(userId: string) {
    const communities = await this.prisma.community.findMany({
      where: {
        members: {
          some: { user_id: userId },
        },
      },
      select: {
        id: true,
        name: true,
        description: true,
        category: true,
        avatar_url: true,
        cover_url: true,
        is_public: true,
        is_active: true,
        created_by: true,
        created_at: true,
        updated_at: true,
        _count: {
          select: { members: true },
        },
      },
    });

    return communities;
  }

  async getUserEvents(userId: string, status?: string) {
    const where: any = {
      participants: {
        some: { user_id: userId },
      },
    };

    if (status) {
      where.participants.some.status = status;
    }

    const events = await this.prisma.event.findMany({
      where,
      include: {
        community: {
          select: {
            id: true,
            name: true,
            avatar_url: true,
          },
        },
        _count: {
          select: { participants: true },
        },
      },
      orderBy: { start_date: 'desc' },
    });

    return events;
  }

  async myEvents(userId: string) {
    const select = {
      id: true,
      title: true,
      passion: true,
      image_url: true,
      video_url: true,
      start_date: true,
      max_participants: true,
      _count: { select: { participants: true } },
    } as const;

    const [created, joined] = await Promise.all([
      this.prisma.event.findMany({
        where: { created_by: userId },
        select,
        orderBy: { start_date: 'asc' },
      }),
      this.prisma.event.findMany({
        where: {
          created_by: { not: userId },
          participants: { some: { user_id: userId } },
        },
        select,
        orderBy: { start_date: 'asc' },
      }),
    ]);

    return {
      created: created.map(toMyEvent),
      joined: joined.map(toMyEvent),
    };
  }
}
