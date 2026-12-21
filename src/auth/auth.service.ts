import { Injectable, UnauthorizedException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../common/prisma/prisma.service';
import { ClerkAvatarService } from '../users/clerk-avatar.service';
import { UsersService } from '../users/users.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import * as bcrypt from 'bcryptjs';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private usersService: UsersService,
    private clerkAvatars: ClerkAvatarService,
  ) {}

  async register(registerDto: RegisterDto) {
    const { email, username, first_name, last_name, password, interests } = registerDto;

    // Check if user already exists
    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [{ email }, { username }],
      },
    });

    if (existingUser) {
      throw new ConflictException('Email ou nom d\'utilisateur déjà utilisé');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Create user
    const user = await this.prisma.user.create({
      data: {
        email,
        username,
        first_name,
        last_name,
        password: hashedPassword,
        interests: interests || [],
      },
      select: {
        id: true,
        email: true,
        username: true,
        first_name: true,
        last_name: true,
        interests: true,
        created_at: true,
      },
    });

    // Generate JWT
    const token = this.jwtService.sign({ id: user.id, email: user.email });

    return {
      user,
      token,
    };
  }

  async login(loginDto: LoginDto) {
    const { email, password } = loginDto;

    // Find user
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        username: true,
        first_name: true,
        last_name: true,
        password: true,
        is_active: true,
        interests: true,
      },
    });

    if (!user || !user.is_active || !user.password) {
      throw new UnauthorizedException('Identifiants invalides');
    }

    // Check password
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Identifiants invalides');
    }

    // Generate JWT
    const token = this.jwtService.sign({ id: user.id, email: user.email });

    // Remove password from response
    const { password: _, ...userWithoutPassword } = user;

    return {
      user: userWithoutPassword,
      token,
    };
  }

  async validateUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        username: true,
        first_name: true,
        last_name: true,
        is_active: true,
        passions: true,
      },
    });

    if (!user || !user.is_active) {
      return null;
    }

    return user;
  }

  /**
   * Relie un JWT Clerk (`sub=user_...`) à un User Prisma :
   * 1) match `clerk_id`
   * 2) sinon match `email` puis pose `clerk_id`
   * 3) sinon crée un User (password null) avec email/nom Clerk
   */
  async findOrCreateFromClerk(payload: Record<string, unknown>) {
    const clerkId = typeof payload.sub === 'string' ? payload.sub : null;
    if (!clerkId || !clerkId.startsWith('user_')) {
      return null;
    }

    const userSelect = {
      id: true,
      email: true,
      username: true,
      first_name: true,
      last_name: true,
      is_active: true,
      clerk_id: true,
      avatar_url: true,
    } as const;

    const existingByClerk = await this.prisma.user.findUnique({
      where: { clerk_id: clerkId },
      select: userSelect,
    });
    if (existingByClerk) {
      return existingByClerk.is_active ? this.withStoredAvatar(existingByClerk) : null;
    }

    const profile = await this.resolveClerkProfile(clerkId, payload);
    if (!profile?.email) {
      throw new UnauthorizedException(
        'Impossible de résoudre l’email Clerk (ajoutez-le au JWT template ou configurez CLERK_SECRET_KEY)',
      );
    }

    const existingByEmail = await this.prisma.user.findUnique({
      where: { email: profile.email },
      select: userSelect,
    });
    if (existingByEmail) {
      if (!existingByEmail.is_active) {
        return null;
      }
      const linked = await this.prisma.user.update({
        where: { id: existingByEmail.id },
        data: {
          clerk_id: clerkId,
          first_name: existingByEmail.first_name || profile.first_name,
          last_name: existingByEmail.last_name || profile.last_name,
        },
        select: userSelect,
      });
      return this.withStoredAvatar(linked);
    }

    const username = await this.allocateUsername(profile.email, clerkId);
    const created = await this.prisma.user.create({
      data: {
        email: profile.email,
        username,
        first_name: profile.first_name,
        last_name: profile.last_name,
        clerk_id: clerkId,
        password: null,
        is_verified: true,
        interests: [],
      },
      select: userSelect,
    });
    return this.withStoredAvatar(created);
  }

  private async withStoredAvatar<T extends { id: string; clerk_id: string | null; avatar_url: string | null }>(user: T): Promise<T> {
    const avatar_url = await this.clerkAvatars.remember(user);
    return avatar_url === user.avatar_url ? user : { ...user, avatar_url };
  }

  private async resolveClerkProfile(
    clerkId: string,
    payload: Record<string, unknown>,
  ): Promise<{ email: string; first_name: string; last_name: string } | null> {
    const emailFromToken = this.extractEmailFromPayload(payload);
    const firstFromToken =
      (typeof payload.first_name === 'string' && payload.first_name) ||
      (typeof payload.given_name === 'string' && payload.given_name) ||
      '';
    const lastFromToken =
      (typeof payload.last_name === 'string' && payload.last_name) ||
      (typeof payload.family_name === 'string' && payload.family_name) ||
      '';

    if (emailFromToken) {
      return {
        email: emailFromToken.toLowerCase(),
        first_name: firstFromToken || emailFromToken.split('@')[0] || 'User',
        last_name: lastFromToken || 'Clerk',
      };
    }

    const secret = process.env.CLERK_SECRET_KEY;
    if (!secret) {
      return null;
    }

    const response = await fetch(`https://api.clerk.com/v1/users/${clerkId}`, {
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      first_name?: string | null;
      last_name?: string | null;
      username?: string | null;
      email_addresses?: Array<{
        email_address?: string;
        id?: string;
      }>;
      primary_email_address_id?: string | null;
    };

    const primary =
      data.email_addresses?.find(
        (item) => item.id && item.id === data.primary_email_address_id,
      ) || data.email_addresses?.[0];
    const email = primary?.email_address?.toLowerCase();
    if (!email) {
      return null;
    }

    return {
      email,
      first_name: data.first_name || data.username || email.split('@')[0] || 'User',
      last_name: data.last_name || 'Clerk',
    };
  }

  private extractEmailFromPayload(payload: Record<string, unknown>): string | null {
    const directKeys = ['email', 'email_address', 'primary_email_address'];
    for (const key of directKeys) {
      const value = payload[key];
      if (typeof value === 'string' && value.includes('@')) {
        return value;
      }
    }
    return null;
  }

  private async allocateUsername(email: string, clerkId: string): Promise<string> {
    const local = email
      .split('@')[0]
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 24);
    const suffix = clerkId.replace(/^user_/, '').slice(-6).toLowerCase();
    const candidates = [
      local,
      `${local}_${suffix}`,
      `clerk_${suffix}`,
      `clerk_${clerkId.replace(/^user_/, '').slice(-12).toLowerCase()}`,
    ];

    for (const candidate of candidates) {
      if (!candidate) continue;
      const taken = await this.prisma.user.findUnique({
        where: { username: candidate },
        select: { id: true },
      });
      if (!taken) {
        return candidate;
      }
    }

    return `clerk_${Date.now().toString(36)}`;
  }

  generateToken(user: any) {
    return this.jwtService.sign({ id: user.id, email: user.email });
  }
}