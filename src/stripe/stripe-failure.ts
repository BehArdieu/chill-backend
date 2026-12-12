export const STRIPE_CONNECT_NOT_ENABLED = 'stripe_connect_not_enabled';
export const STRIPE_INVALID_KEY = 'stripe_invalid_key';
export const STRIPE_API_ERROR = 'stripe_api_error';

export type StripeClientCode =
  | typeof STRIPE_CONNECT_NOT_ENABLED
  | typeof STRIPE_INVALID_KEY
  | typeof STRIPE_API_ERROR;

export type StripeFailure = {
  code: StripeClientCode;
  message: string;
  logType: string;
  logCode: string;
};

type StripeErrorShape = {
  type?: unknown;
  rawType?: unknown;
  code?: unknown;
  name?: unknown;
  message?: unknown;
};

export function isPublishableStripeKey(key: string): boolean {
  return key.startsWith('pk_');
}

export function classifyStripeFailure(error: unknown): StripeFailure {
  const facts = stripeErrorFacts(error);
  const message = typeof (error as StripeErrorShape | null)?.message === 'string'
    ? (error as { message: string }).message
    : '';

  if (mentionsPublishableKey(message)) {
    return {
      code: STRIPE_INVALID_KEY,
      message: 'Une clé publique Stripe (pk_…) a été utilisée à la place de la clé secrète.',
      logType: facts.logType,
      logCode: facts.logCode,
    };
  }
  if (connectNotEnabled(message)) {
    return {
      code: STRIPE_CONNECT_NOT_ENABLED,
      message: 'Active Stripe Connect dans le tableau de bord Stripe.',
      logType: facts.logType,
      logCode: facts.logCode,
    };
  }
  if (facts.rawType === 'authentication_error' || facts.type === 'StripeAuthenticationError') {
    return {
      code: STRIPE_INVALID_KEY,
      message: 'La clé secrète Stripe est invalide.',
      logType: facts.logType,
      logCode: facts.logCode,
    };
  }
  return {
    code: STRIPE_API_ERROR,
    message: 'Stripe n’a pas pu traiter l’appel.',
    logType: facts.logType,
    logCode: facts.logCode,
  };
}

function stripeErrorFacts(error: unknown): { type: string; rawType: string; logType: string; logCode: string } {
  if (!error || typeof error !== 'object') {
    return { type: 'unknown', rawType: 'none', logType: 'unknown', logCode: 'none' };
  }
  const record = error as StripeErrorShape;
  const type = stringField(record.type) || stringField(record.name) || 'unknown';
  const rawType = stringField(record.rawType) || 'none';
  const code = stringField(record.code) || 'none';
  return {
    type,
    rawType,
    logType: `${safeToken(type)}/${safeToken(rawType)}`,
    logCode: safeToken(code),
  };
}

function stringField(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function formatStripeFailureLog(operation: string, error: unknown): string {
  const failure = classifyStripeFailure(error);
  const detail = publicStripeErrorDetail(error);
  return `Appel Stripe échoué (${safeToken(operation)}, ${failure.logType}, code=${failure.logCode}, param=${detail.param}, request=${detail.requestId}): ${detail.message}`;
}

export function publicStripeErrorDetail(error: unknown): { message: string; param: string; requestId: string } {
  if (!error || typeof error !== 'object') {
    return { message: '(sans message)', param: 'none', requestId: 'none' };
  }
  const record = error as { message?: unknown; param?: unknown; requestId?: unknown };
  const message = redactStripeText(typeof record.message === 'string' ? record.message : '');
  const param = typeof record.param === 'string' ? record.param : '';
  const requestId = typeof record.requestId === 'string' ? record.requestId : '';
  return {
    message: message || '(sans message)',
    param: safeParam(param),
    requestId: safeRequestId(requestId),
  };
}

function safeToken(value: string): string {
  if (/^[A-Za-z0-9_]+$/.test(value) && value.length <= 80) {
    return value;
  }
  return 'unsafe';
}

function safeParam(value: string): string {
  if (!value) {
    return 'none';
  }
  if (/(?:sk|pk|rk|whsec)_/i.test(value)) {
    return 'unsafe';
  }
  if (/^[A-Za-z0-9_.[\]-]+$/.test(value) && value.length <= 120) {
    return value;
  }
  return 'unsafe';
}

function safeRequestId(value: string): string {
  if (!value) {
    return 'none';
  }
  if (/^req_[A-Za-z0-9]+$/.test(value) && value.length <= 80) {
    return value;
  }
  return 'unsafe';
}

function redactStripeText(value: string): string {
  const redacted = value
    .replace(/\b(?:sk|pk|rk|whsec)_[A-Za-z0-9_]+/g, '[secret]')
    .replace(/[\r\n]+/g, ' ')
    .trim();
  return redacted.slice(0, 4000);
}

function mentionsPublishableKey(message: string): boolean {
  return /publishable/i.test(message);
}

function connectNotEnabled(message: string): boolean {
  return /signed up for connect/i.test(message)
    || (/stripe connect/i.test(message) && /not enabled|activate|sign up/i.test(message))
    || /account\/applications\/settings/i.test(message);
}
