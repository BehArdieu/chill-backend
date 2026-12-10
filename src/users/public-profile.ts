export const publicProfileSelect = {
  id: true,
  username: true,
  first_name: true,
  last_name: true,
  passions: true,
} as const;

export function toPublicProfile(user: {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  passions: string[];
}): { id: string; name: string; passions: string[] } {
  const name = [user.first_name, user.last_name]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');

  return {
    id: user.id,
    name: name || user.username,
    passions: user.passions,
  };
}
