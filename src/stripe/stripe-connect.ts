export const DEFAULT_CONNECT_DEEP_LINK = 'chill://stripe-connect';

export type ConnectSnapshot = {
  stripe_account_id: string;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
};

export type ConnectStatus = {
  has_account: boolean;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
};

export function platformCollectsLosses(account: {
  controller?: { losses?: { payments?: string | null } | null } | null;
}): boolean {
  return account.controller?.losses?.payments === 'application';
}

export function snapshotFromStripeAccount(account: {
  id: string;
  charges_enabled?: boolean;
  payouts_enabled?: boolean;
  details_submitted?: boolean;
}): ConnectSnapshot {
  return {
    stripe_account_id: account.id,
    charges_enabled: account.charges_enabled === true,
    payouts_enabled: account.payouts_enabled === true,
    details_submitted: account.details_submitted === true,
  };
}

export function toConnectStatus(account: Omit<ConnectSnapshot, 'stripe_account_id'> | null): ConnectStatus {
  if (!account) {
    return {
      has_account: false,
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: false,
    };
  }
  return {
    has_account: true,
    charges_enabled: account.charges_enabled,
    payouts_enabled: account.payouts_enabled,
    details_submitted: account.details_submitted,
  };
}

export function connectReturnUrls(env: {
  PUBLIC_API_URL?: string;
  STRIPE_CONNECT_RETURN_URL?: string;
  STRIPE_CONNECT_REFRESH_URL?: string;
}): { returnUrl: string; refreshUrl: string } | null {
  const returnUrl = env.STRIPE_CONNECT_RETURN_URL?.trim();
  const refreshUrl = env.STRIPE_CONNECT_REFRESH_URL?.trim();
  if (returnUrl && refreshUrl) {
    return { returnUrl, refreshUrl };
  }
  if (returnUrl || refreshUrl) {
    return null;
  }
  const base = env.PUBLIC_API_URL?.trim().replace(/\/$/, '');
  if (!base) {
    return null;
  }
  return {
    returnUrl: `${base}/stripe/connect/return`,
    refreshUrl: `${base}/stripe/connect/refresh`,
  };
}

export function connectAppUrl(deepLink: string | undefined, kind: 'return' | 'refresh'): string {
  const base = (deepLink?.trim() || DEFAULT_CONNECT_DEEP_LINK).replace(/\/$/, '');
  return `${base}/${kind}`;
}

export function isUniqueViolation(error: unknown): boolean {
  return Boolean(
    error && typeof error === 'object' && 'code' in error && (error as { code?: unknown }).code === 'P2002',
  );
}
