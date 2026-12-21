/**
 * Photo Clerk à recopier dans users.avatar_url.
 * Seulement quand le compte a une vraie image (`has_image`) et une URL https.
 * La photo d’un événement n’est pas une photo de profil : elle ne passe pas ici.
 */
export function clerkAvatarUrl(clerkUser: unknown): string | null {
  if (!clerkUser || typeof clerkUser !== 'object') {
    return null;
  }

  const record = clerkUser as { has_image?: unknown; image_url?: unknown };
  if (record.has_image !== true || typeof record.image_url !== 'string') {
    return null;
  }

  const url = record.image_url.trim();
  if (!url || !/^https:\/\//i.test(url)) {
    return null;
  }

  return url;
}
