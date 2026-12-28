import { participantName } from '../events/event-capacity';
import { ReportReason, ReportTargetType } from './moderation';

export const REPORT_TYPE_LABELS: Record<ReportTargetType, string> = {
  event: 'événement',
  event_message: 'message',
  user: 'utilisateur',
};

export type ReportEmailInput = {
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason | string;
  reporterId: string;
  reporter: {
    username: string;
    first_name: string;
    last_name: string;
  } | null;
  reportedAt: Date;
};

export function formatReporter(reporterId: string, reporter: ReportEmailInput['reporter']): string {
  if (!reporter) {
    return reporterId;
  }
  const name = participantName(reporter);
  if (name && name !== reporter.username) {
    return `${name} (@${reporter.username}, ${reporterId})`;
  }
  return `@${reporter.username} (${reporterId})`;
}

/** Texte du mail support : type, identifiant, motif, signaleur, date. Aucun jeton. */
export function buildReportEmail(input: ReportEmailInput): { subject: string; text: string } {
  const typeLabel = REPORT_TYPE_LABELS[input.targetType] ?? input.targetType;
  const date = input.reportedAt.toISOString();
  const reporter = formatReporter(input.reporterId, input.reporter);

  return {
    subject: `Nouveau signalement Lokamp — ${typeLabel}`,
    text: [
      'Nouveau signalement Lokamp',
      '',
      `Type : ${typeLabel}`,
      `Identifiant : ${input.targetId}`,
      `Motif : ${input.reason}`,
      `Signalé par : ${reporter}`,
      `Date : ${date}`,
    ].join('\n'),
  };
}
