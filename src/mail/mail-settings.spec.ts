import { inspectMailSettings, parseMailbox, readMailSettings } from './mail-settings';

const ACCOUNT_ID = '0123456789abcdef0123456789abcdef';

const full: Record<string, string> = {
  CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID,
  SMTP_PASS: 'secret-pass',
  MAIL_FROM: 'Lokamp <noreply@lokamp.app>',
};

describe('configuration e-mail Cloudflare', () => {
  it('réutilise SMTP_PASS et le destinataire support par défaut', () => {
    expect(readMailSettings((key) => full[key])).toEqual({
      accountId: ACCOUNT_ID,
      token: 'secret-pass',
      from: { address: 'noreply@lokamp.app', name: 'Lokamp' },
      fromDisplay: 'Lokamp <noreply@lokamp.app>',
      to: 'support@lokamp.app',
      toDisplay: 'support@lokamp.app',
    });
  });

  it('préfère CLOUDFLARE_API_TOKEN à SMTP_PASS et prend MAIL_TO', () => {
    expect(
      readMailSettings((key) =>
        ({
          ...full,
          CLOUDFLARE_API_TOKEN: 'cf-token',
          MAIL_TO: 'modo@lokamp.app',
        })[key],
      ),
    ).toMatchObject({ token: 'cf-token', to: 'modo@lokamp.app' });
  });

  it('renvoie null dès qu’une variable requise manque, sans exposer les valeurs', () => {
    for (const name of ['CLOUDFLARE_ACCOUNT_ID', 'MAIL_FROM']) {
      const inspection = inspectMailSettings((key) => ({ ...full, [name]: '  ' })[key]);
      expect(inspection.settings).toBeNull();
      expect(inspection.missing).toContain(name);
      expect(JSON.stringify(inspection)).not.toContain('secret-pass');
    }

    const noToken = inspectMailSettings((key) => ({ ...full, SMTP_PASS: '' })[key]);
    expect(noToken.settings).toBeNull();
    expect(noToken.missing).toEqual(expect.arrayContaining(['CLOUDFLARE_API_TOKEN', 'SMTP_PASS']));
    expect(JSON.stringify(noToken)).not.toContain('secret-pass');
  });

  it('retire les guillemets Railway et refuse un identifiant ou une adresse invalide', () => {
    expect(
      readMailSettings((key) =>
        ({
          CLOUDFLARE_ACCOUNT_ID: `"${ACCOUNT_ID}"`,
          SMTP_PASS: "'secret-pass'",
          MAIL_FROM: ' Lokamp <noreply@lokamp.app> ',
        })[key],
      ),
    ).toMatchObject({ accountId: ACCOUNT_ID, token: 'secret-pass' });

    const badAccount = inspectMailSettings((key) => ({ ...full, CLOUDFLARE_ACCOUNT_ID: 'not-an-id' })[key]);
    expect(badAccount.settings).toBeNull();
    expect(badAccount.invalid).toEqual(['CLOUDFLARE_ACCOUNT_ID']);

    const badFrom = inspectMailSettings((key) => ({ ...full, MAIL_FROM: 'pas-une-adresse' })[key]);
    expect(badFrom.settings).toBeNull();
    expect(badFrom.invalid).toEqual(['MAIL_FROM']);
  });
});

describe('parseMailbox', () => {
  it('lit une adresse seule ou un nom d’affichage', () => {
    expect(parseMailbox('noreply@lokamp.app')).toBe('noreply@lokamp.app');
    expect(parseMailbox('Lokamp <noreply@lokamp.app>')).toEqual({
      address: 'noreply@lokamp.app',
      name: 'Lokamp',
    });
    expect(parseMailbox('"Lokamp Support" <noreply@lokamp.app>')).toEqual({
      address: 'noreply@lokamp.app',
      name: 'Lokamp Support',
    });
    expect(parseMailbox('invalide')).toBeNull();
  });
});
