export const publicProfileSelect = {
  id: true,
  username: true,
  first_name: true,
  last_name: true,
  avatar_url: true,
  passions: true,
} as const;

export function toPublicProfile(user: {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  avatar_url?: string | null;
  passions: string[];
}): { id: string; name: string; avatar_url: string | null; passions: string[] } {
  const name = [user.first_name, user.last_name]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');

  return {
    id: user.id,
    name: name || user.username,
    avatar_url: user.avatar_url?.trim() || null,
    passions: user.passions,
  };
}
