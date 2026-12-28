/** Railway et les .env gardent parfois les guillemets collés avec la valeur. */
export function cleanEnvValue(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
}

export const DEFAULT_REPORT_MAIL_TO = 'support@lokamp.app';

export const REQUIRED_MAIL_VARIABLES = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'] as const;

export type MailSettings = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
};

export type MailInspection = {
  settings: MailSettings | null;
  missing: string[];
  invalid: string[];
};

function parsePort(raw: string): number | null {
  if (!raw) {
    return 587;
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }
  return port;
}

function parseSecure(raw: string, port: number): boolean | null {
  if (!raw) {
    return port === 465;
  }
  const value = raw.toLowerCase();
  if (value === '1' || value === 'true' || value === 'yes') {
    return true;
  }
  if (value === '0' || value === 'false' || value === 'no') {
    return false;
  }
  return null;
}

/**
 * Lit la config SMTP. `missing` et `invalid` ne listent que des noms de variables,
 * jamais leurs valeurs.
 */
export function inspectMailSettings(get: (key: string) => string | undefined): MailInspection {
  const raw = {
    SMTP_HOST: cleanEnvValue(get('SMTP_HOST')),
    SMTP_PORT: cleanEnvValue(get('SMTP_PORT')),
    SMTP_SECURE: cleanEnvValue(get('SMTP_SECURE')),
    SMTP_USER: cleanEnvValue(get('SMTP_USER')),
    SMTP_PASS: cleanEnvValue(get('SMTP_PASS')),
    MAIL_FROM: cleanEnvValue(get('MAIL_FROM')),
    MAIL_TO: cleanEnvValue(get('MAIL_TO')),
  };

  const missing = REQUIRED_MAIL_VARIABLES.filter((name) => !raw[name]);
  const invalid: string[] = [];

  const port = parsePort(raw.SMTP_PORT);
  if (raw.SMTP_PORT && port === null) {
    invalid.push('SMTP_PORT');
  }
  const secure = port === null ? null : parseSecure(raw.SMTP_SECURE, port);
  if (raw.SMTP_SECURE && secure === null) {
    invalid.push('SMTP_SECURE');
  }

  if (missing.length > 0 || invalid.length > 0 || port === null || secure === null) {
    return { settings: null, missing, invalid };
  }

  return {
    settings: {
      host: raw.SMTP_HOST,
      port,
      secure,
      user: raw.SMTP_USER,
      pass: raw.SMTP_PASS,
      from: raw.MAIL_FROM,
      to: raw.MAIL_TO || DEFAULT_REPORT_MAIL_TO,
    },
    missing,
    invalid,
  };
}

export function readMailSettings(get: (key: string) => string | undefined): MailSettings | null {
  return inspectMailSettings(get).settings;
}
