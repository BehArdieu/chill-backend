import { inspectMailSettings, readMailSettings } from './mail-settings';

const full: Record<string, string> = {
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_USER: 'reports',
  SMTP_PASS: 'secret-pass',
  MAIL_FROM: 'Lokamp <noreply@lokamp.app>',
};

describe('configuration SMTP', () => {
  it('lit les variables, le port 587 et le destinataire support par défaut', () => {
    expect(readMailSettings((key) => full[key])).toEqual({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      user: 'reports',
      pass: 'secret-pass',
      from: 'Lokamp <noreply@lokamp.app>',
      to: 'support@lokamp.app',
    });
  });

  it('prend MAIL_TO, le port 465 et SMTP_SECURE', () => {
    expect(
      readMailSettings((key) => ({ ...full, SMTP_PORT: '465', MAIL_TO: 'modo@lokamp.app' })[key]),
    ).toMatchObject({ port: 465, secure: true, to: 'modo@lokamp.app' });
    expect(readMailSettings((key) => ({ ...full, SMTP_SECURE: 'true' })[key])?.secure).toBe(true);
  });

  it('renvoie null dès qu’une variable requise manque, sans exposer les valeurs', () => {
    for (const name of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM']) {
      const inspection = inspectMailSettings((key) => ({ ...full, [name]: '  ' })[key]);
      expect(inspection.settings).toBeNull();
      expect(inspection.missing).toContain(name);
      expect(JSON.stringify(inspection)).not.toContain('secret-pass');
    }
  });

  it('retire les guillemets Railway et refuse un port invalide', () => {
    expect(
      readMailSettings((key) =>
        ({
          SMTP_HOST: '"smtp.example.com"',
          SMTP_USER: ' reports ',
          SMTP_PASS: "'secret-pass'",
          MAIL_FROM: ' Lokamp <noreply@lokamp.app> ',
        })[key],
      ),
    ).toMatchObject({ host: 'smtp.example.com', user: 'reports', port: 587 });

    const badPort = inspectMailSettings((key) => ({ ...full, SMTP_PORT: 'abc' })[key]);
    expect(badPort.settings).toBeNull();
    expect(badPort.invalid).toEqual(['SMTP_PORT']);
  });
});
