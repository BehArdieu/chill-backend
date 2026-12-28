import { PrismaService } from '../common/prisma/prisma.service';

/**
 * Identifiants masqués pour `userId` : personnes qu’il a bloquées, et personnes
 * qui l’ont bloqué. Vide si anonyme. Un blocage coupe la visibilité des deux côtés.
 */
export async function blockedUserIds(
  prisma: Pick<PrismaService, 'userBlock'>,
  userId: string | undefined,
): Promise<string[]> {
  if (!userId) {
    return [];
  }
  const rows = await prisma.userBlock.findMany({
    where: {
      OR: [{ blocker_id: userId }, { blocked_id: userId }],
    },
    select: { blocker_id: true, blocked_id: true },
  });
  const hidden = new Set<string>();
  for (const row of rows) {
    hidden.add(row.blocker_id === userId ? row.blocked_id : row.blocker_id);
  }
  return [...hidden];
}

/** Vrai si l’un des deux a bloqué l’autre. */
export async function isHiddenPair(
  prisma: Pick<PrismaService, 'userBlock'>,
  userId: string | undefined,
  otherId: string | null | undefined,
): Promise<boolean> {
  if (!userId || !otherId || userId === otherId) {
    return false;
  }
  const hidden = await blockedUserIds(prisma, userId);
  return hidden.includes(otherId);
}
