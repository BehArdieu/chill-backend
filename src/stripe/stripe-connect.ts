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

type CapabilityStatus = { status?: string | null } | null | undefined;

export type V2ConnectAccount = {
  id: string;
  defaults?: {
    responsibilities?: { losses_collector?: string | null } | null;
  } | null;
  configuration?: {
    recipient?: {
      capabilities?: {
        stripe_balance?: {
          stripe_transfers?: CapabilityStatus;
          payouts?: CapabilityStatus;
        } | null;
      } | null;
    } | null;
  } | null;
  requirements?: {
    summary?: { minimum_deadline?: { status?: string | null } | null } | null;
    entries?: Array<{
      awaiting_action_from?: string | null;
      minimum_deadline?: { status?: string | null } | null;
    }> | null;
  } | null;
};

const KEEPING_TRANSFER_STATUSES = new Set(['active', 'pending', 'restricted']);

export function accountMustBeReplaced(account: V2ConnectAccount): boolean {
  if (account.defaults?.responsibilities?.losses_collector === 'application') {
    return true;
  }
  if (platformCollectsLosses(account as { controller?: { losses?: { payments?: string | null } } })) {
    return true;
  }
  const status = account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status;
  return !status || !KEEPING_TRANSFER_STATUSES.has(status);
}

export function v2AccountIncompatible(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const record = error as { code?: unknown; raw?: { code?: unknown }; message?: unknown };
  const code = typeof record.code === 'string'
    ? record.code
    : typeof record.raw?.code === 'string'
      ? record.raw.code
      : '';
  if (code === 'v1_account_instead_of_v2_account' || code === 'account_not_yet_compatible_with_v2') {
    return true;
  }
  const message = typeof record.message === 'string' ? record.message : '';
  return /accounts v1/i.test(message) && /\/v2\/core\/accounts/i.test(message);
}

export function snapshotFromV2Account(account: V2ConnectAccount): ConnectSnapshot {
  const balance = account.configuration?.recipient?.capabilities?.stripe_balance;
  return {
    stripe_account_id: account.id,
    charges_enabled: balance?.stripe_transfers?.status === 'active',
    payouts_enabled: balance?.payouts?.status === 'active',
    details_submitted: !creatorStillOwes(account.requirements),
  };
}

export function snapshotFromConnectPayload(account: Record<string, unknown>): ConnectSnapshot | null {
  const id = typeof account.id === 'string' ? account.id : '';
  if (!id) {
    return null;
  }
  if (account.configuration && typeof account.configuration === 'object') {
    return snapshotFromV2Account({ id, ...account } as V2ConnectAccount);
  }
  return snapshotFromStripeAccount({
    id,
    charges_enabled: account.charges_enabled === true,
    payouts_enabled: account.payouts_enabled === true,
    details_submitted: account.details_submitted === true,
  });
}

function creatorStillOwes(requirements: V2ConnectAccount['requirements']): boolean {
  if (!requirements) {
    return true;
  }
  const entries = requirements.entries;
  if (entries) {
    return entries.some((entry) =>
      entry.awaiting_action_from !== 'stripe'
      && (entry.minimum_deadline?.status === 'currently_due' || entry.minimum_deadline?.status === 'past_due'),
    );
  }
  const summary = requirements.summary?.minimum_deadline?.status;
  return summary === 'currently_due' || summary === 'past_due';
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
