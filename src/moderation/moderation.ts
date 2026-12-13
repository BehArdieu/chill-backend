export const REPORT_TARGET_TYPES = ['event', 'event_message', 'user'] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_REASONS = [
  'spam',
  'inappropriate',
  'harassment',
  'hate',
  'scam',
  'illegal',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_DETAILS_MAX = 500;

/** Une personne ne se signale pas, ne se bloque pas elle-même. */
export function isSelf(actorId: string, targetId: string): boolean {
  return actorId.toLowerCase() === targetId.toLowerCase();
}

export function cleanReportDetails(details: string | null | undefined): string | null {
  const text = typeof details === 'string' ? details.trim() : '';
  return text ? text.slice(0, REPORT_DETAILS_MAX) : null;
}
