import { PrismaService } from '../common/prisma/prisma.service';

/** Identifiants des utilisateurs bloqués par `userId`. Vide si anonyme. */
export async function blockedUserIds(
  prisma: Pick<PrismaService, 'userBlock'>,
  userId: string | undefined,
): Promise<string[]> {
  if (!userId) {
    return [];
  }
  const rows = await prisma.userBlock.findMany({
    where: { blocker_id: userId },
    select: { blocked_id: true },
  });
  return rows.map((row) => row.blocked_id);
}
