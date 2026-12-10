export function isEventOrganizer(createdBy: string | null, userId: string): boolean {
  if (!createdBy) {
    return false;
  }
  return createdBy.toLowerCase() === userId.toLowerCase();
}

export function joinConflict(
  alreadyJoined: boolean,
  participantsCount: number,
  maxParticipants: number | null,
): 'already' | 'full' | null {
  if (alreadyJoined) {
    return 'already';
  }
  if (maxParticipants != null && participantsCount >= maxParticipants) {
    return 'full';
  }
  return null;
}

export function maxParticipantsFits(requested: number, currentCount: number): boolean {
  return Number.isInteger(requested) && requested >= 1 && requested >= currentCount;
}

export function spotsLeft(
  participantsCount: number,
  maxParticipants: number | null,
): number | null {
  if (maxParticipants == null) {
    return null;
  }
  return Math.max(0, maxParticipants - participantsCount);
}

export function participantName(user: {
  username: string;
  first_name: string;
  last_name: string;
}): string {
  const full = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  return full || user.username;
}
