import { buildReportEmail, formatReporter } from './report-email';

const reporterId = '11111111-1111-4111-8111-111111111111';
const targetId = '33333333-3333-4333-8333-333333333333';
const reportedAt = new Date('2026-12-28T18:46:00.000Z');

describe('e-mail de signalement', () => {
  it('nomme le type, l’identifiant, le motif, le signaleur et la date', () => {
    const mail = buildReportEmail({
      targetType: 'event',
      targetId,
      reason: 'scam',
      reporterId,
      reporter: { username: 'lea', first_name: 'Léa', last_name: 'Martin' },
      reportedAt,
    });

    expect(mail.subject).toBe('Nouveau signalement Lokamp — événement');
    expect(mail.text).toContain('Type : événement');
    expect(mail.text).toContain(`Identifiant : ${targetId}`);
    expect(mail.text).toContain('Motif : scam');
    expect(mail.text).toContain(`Signalé par : Léa Martin (@lea, ${reporterId})`);
    expect(mail.text).toContain('Date : 2026-12-28T18:46:00.000Z');
    expect(mail.text).not.toMatch(/token|jwt|password|secret|bearer/i);
  });

  it('libellé message et utilisateur, et identifiant seul si le profil manque', () => {
    expect(
      buildReportEmail({
        targetType: 'event_message',
        targetId,
        reason: 'harassment',
        reporterId,
        reporter: null,
        reportedAt,
      }).text,
    ).toContain('Type : message');
    expect(
      buildReportEmail({
        targetType: 'user',
        targetId,
        reason: 'spam',
        reporterId,
        reporter: { username: 'lea', first_name: '', last_name: '' },
        reportedAt,
      }).text,
    ).toContain('Type : utilisateur');
    expect(formatReporter(reporterId, null)).toBe(reporterId);
  });
});
