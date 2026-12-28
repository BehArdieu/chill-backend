/** Railway et les .env gardent parfois les guillemets collés avec la valeur. */
export function cleanEnvValue(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
}

export const DEFAULT_REPORT_MAIL_TO = 'support@lokamp.app';

export const CLOUDFLARE_EMAIL_SEND_URL =
  'https://api.cloudflare.com/client/v4/accounts/{account_id}/email/sending/send';

/** Identifiant de compte Cloudflare : 32 caractères hexadécimaux. */
const ACCOUNT_ID_PATTERN = /^[a-f0-9]{32}$/i;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type CloudflareEmailAddress = string | { address: string; name?: string };

export type MailSettings = {
  accountId: string;
  token: string;
  from: CloudflareEmailAddress;
  fromDisplay: string;
  to: CloudflareEmailAddress;
  toDisplay: string;
};

export type MailInspection = {
  settings: MailSettings | null;
  missing: string[];
  invalid: string[];
};

/**
 * Lit `Nom <adresse@domaine>` ou une adresse seule.
 * Renvoie null si aucune adresse e-mail n’est lisible.
 */
export function parseMailbox(raw: string): CloudflareEmailAddress | null {
  const value = raw.trim();
  if (!value) {
    return null;
  }

  const named = value.match(/^(?:"([^"]+)"|([^<>]+?))\s*<([^<>]+)>$/);
  if (named) {
    const name = (named[1] ?? named[2] ?? '').trim();
    const address = named[3].trim();
    if (!EMAIL_PATTERN.test(address)) {
      return null;
    }
    return name ? { address, name } : address;
  }

  if (EMAIL_PATTERN.test(value)) {
    return value;
  }
  return null;
}

export function mailboxDisplay(from: CloudflareEmailAddress): string {
  return typeof from === 'string' ? from : from.name ? `${from.name} <${from.address}>` : from.address;
}

/**
 * Lit la config d’envoi Cloudflare. `missing` et `invalid` ne listent que des noms
 * de variables, jamais leurs valeurs.
 *
 * Jeton : `CLOUDFLARE_API_TOKEN` s’il est défini, sinon `SMTP_PASS` (même jeton
 * API Cloudflare Email Sending déjà utilisé comme mot de passe SMTP).
 */
export function inspectMailSettings(get: (key: string) => string | undefined): MailInspection {
  const raw = {
    CLOUDFLARE_ACCOUNT_ID: cleanEnvValue(get('CLOUDFLARE_ACCOUNT_ID')),
    CLOUDFLARE_API_TOKEN: cleanEnvValue(get('CLOUDFLARE_API_TOKEN')),
    SMTP_PASS: cleanEnvValue(get('SMTP_PASS')),
    MAIL_FROM: cleanEnvValue(get('MAIL_FROM')),
    MAIL_TO: cleanEnvValue(get('MAIL_TO')),
  };

  const token = raw.CLOUDFLARE_API_TOKEN || raw.SMTP_PASS;
  const missing: string[] = [];
  if (!raw.CLOUDFLARE_ACCOUNT_ID) {
    missing.push('CLOUDFLARE_ACCOUNT_ID');
  }
  if (!token) {
    missing.push('CLOUDFLARE_API_TOKEN');
    missing.push('SMTP_PASS');
  }
  if (!raw.MAIL_FROM) {
    missing.push('MAIL_FROM');
  }

  const invalid: string[] = [];
  if (raw.CLOUDFLARE_ACCOUNT_ID && !ACCOUNT_ID_PATTERN.test(raw.CLOUDFLARE_ACCOUNT_ID)) {
    invalid.push('CLOUDFLARE_ACCOUNT_ID');
  }

  const from = raw.MAIL_FROM ? parseMailbox(raw.MAIL_FROM) : null;
  if (raw.MAIL_FROM && from === null) {
    invalid.push('MAIL_FROM');
  }

  const toRaw = raw.MAIL_TO || DEFAULT_REPORT_MAIL_TO;
  const to = parseMailbox(toRaw);
  if (raw.MAIL_TO && to === null) {
    invalid.push('MAIL_TO');
  }

  if (missing.length > 0 || invalid.length > 0 || from === null || to === null) {
    return { settings: null, missing, invalid };
  }

  return {
    settings: {
      accountId: raw.CLOUDFLARE_ACCOUNT_ID,
      token,
      from,
      fromDisplay: mailboxDisplay(from),
      to,
      toDisplay: mailboxDisplay(to),
    },
    missing,
    invalid,
  };
}

export function readMailSettings(get: (key: string) => string | undefined): MailSettings | null {
  return inspectMailSettings(get).settings;
}

export function cloudflareSendUrl(accountId: string): string {
  return CLOUDFLARE_EMAIL_SEND_URL.replace('{account_id}', encodeURIComponent(accountId));
}
