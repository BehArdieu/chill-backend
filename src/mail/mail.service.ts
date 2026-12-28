import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { cloudflareSendUrl, inspectMailSettings, MailSettings } from './mail-settings';

export type OutgoingMail = {
  subject: string;
  text: string;
};

const SEND_TIMEOUT_MS = 15_000;

export class MailSendError extends Error {
  readonly status?: number;
  readonly cfCode?: number;
  readonly cfMessage?: string;

  constructor(
    message: string,
    details: { status?: number; cfCode?: number; cfMessage?: string } = {},
  ) {
    super(message);
    this.name = 'MailSendError';
    this.status = details.status;
    this.cfCode = details.cfCode;
    this.cfMessage = details.cfMessage;
  }
}

/** Résumé d’erreur d’envoi sans identifiants ni contenu du message. */
export function describeMailError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'erreur inconnue';
  }
  const status = error instanceof MailSendError ? error.status : (error as { status?: number }).status;
  const cfCode = error instanceof MailSendError ? error.cfCode : undefined;
  const cfMessage = error instanceof MailSendError ? error.cfMessage : undefined;
  const code = (error as { code?: string }).code;
  return [
    `name=${error.name}`,
    code ? `code=${code}` : null,
    status ? `http=${status}` : null,
    cfCode ? `cf=${cfCode}` : null,
    cfMessage ? `cf_message=${cfMessage}` : null,
    `message=${error.message}`,
  ]
    .filter(Boolean)
    .join(' ');
}

type CloudflareSendResponse = {
  success?: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  result?: { message_id?: string } | null;
};

@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const { settings, missing, invalid } = inspectMailSettings((key) => this.config.get<string>(key));
    if (settings) {
      this.logger.log(
        `Envoi d’e-mails prêt : api=cloudflare from=${settings.fromDisplay} to=${settings.toDisplay}`,
      );
      return;
    }
    this.logger.warn(
      `Envoi d’e-mails NON configuré (les signalements restent enregistrés). Variables manquantes : ${missing.join(', ') || 'aucune'}. Variables invalides : ${invalid.join(', ') || 'aucune'}.`,
    );
  }

  isConfigured() {
    return this.settings() !== null;
  }

  /**
   * Envoie un e-mail texte via l’API HTTPS Cloudflare Email Sending.
   * Lève si l’API est configurée et que l’envoi échoue.
   * Sans config, journalise et renvoie false.
   */
  async send(mail: OutgoingMail): Promise<boolean> {
    const settings = this.settings();
    if (!settings) {
      const { missing, invalid } = inspectMailSettings((key) => this.config.get<string>(key));
      this.logger.warn(
        `E-mail non envoyé : API Cloudflare incomplète. Variables manquantes : ${missing.join(', ') || 'aucune'}. Variables invalides : ${invalid.join(', ') || 'aucune'}.`,
      );
      return false;
    }

    await this.postCloudflare(settings, mail);
    return true;
  }

  private settings() {
    return inspectMailSettings((key) => this.config.get<string>(key)).settings;
  }

  private async postCloudflare(settings: MailSettings, mail: OutgoingMail) {
    let response: Response;
    try {
      response = await fetch(cloudflareSendUrl(settings.accountId), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${settings.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: settings.from,
          to: settings.to,
          subject: mail.subject,
          text: mail.text,
        }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw new MailSendError(timedOut ? 'Délai d’envoi dépassé' : 'Connexion à l’API Cloudflare impossible', {
        cfMessage: error instanceof Error ? error.name : undefined,
      });
    }

    const payload = await readJson(response);
    const firstError = payload?.errors?.[0];
    if (!response.ok || payload?.success !== true) {
      throw new MailSendError(firstError?.message || `HTTP ${response.status}`, {
        status: response.status,
        cfCode: firstError?.code,
        cfMessage: firstError?.message,
      });
    }
  }
}

async function readJson(response: Response): Promise<CloudflareSendResponse | null> {
  try {
    return (await response.json()) as CloudflareSendResponse;
  } catch {
    return null;
  }
}
