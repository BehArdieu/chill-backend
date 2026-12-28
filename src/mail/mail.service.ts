import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { inspectMailSettings, MailSettings } from './mail-settings';

export type OutgoingMail = {
  subject: string;
  text: string;
};

/** Résumé d’erreur SMTP sans identifiants ni contenu du message. */
export function describeMailError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'erreur inconnue';
  }
  const code = (error as { code?: string }).code;
  const responseCode = (error as { responseCode?: number }).responseCode;
  return [
    `name=${error.name}`,
    code ? `code=${code}` : null,
    responseCode ? `smtp=${responseCode}` : null,
    `message=${error.message}`,
  ]
    .filter(Boolean)
    .join(' ');
}

@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;
  private transporterKey: string | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const { settings, missing, invalid } = inspectMailSettings((key) => this.config.get<string>(key));
    if (settings) {
      this.logger.log(
        `Envoi d’e-mails prêt : host=${settings.host} port=${settings.port} from=${settings.from} to=${settings.to}`,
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
   * Envoie un e-mail texte. Lève si SMTP est configuré et que l’envoi échoue.
   * Sans config, journalise et renvoie false.
   */
  async send(mail: OutgoingMail): Promise<boolean> {
    const settings = this.settings();
    if (!settings) {
      const { missing, invalid } = inspectMailSettings((key) => this.config.get<string>(key));
      this.logger.warn(
        `E-mail non envoyé : SMTP incomplet. Variables manquantes : ${missing.join(', ') || 'aucune'}. Variables invalides : ${invalid.join(', ') || 'aucune'}.`,
      );
      return false;
    }

    await this.transport(settings).sendMail({
      from: settings.from,
      to: settings.to,
      subject: mail.subject,
      text: mail.text,
    });
    return true;
  }

  private settings() {
    return readSettings(this.config);
  }

  private transport(settings: MailSettings) {
    const key = `${settings.host}:${settings.port}:${settings.secure}:${settings.user}`;
    if (!this.transporter || this.transporterKey !== key) {
      this.transporter = createTransport({
        host: settings.host,
        port: settings.port,
        secure: settings.secure,
        auth: { user: settings.user, pass: settings.pass },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });
      this.transporterKey = key;
    }
    return this.transporter;
  }
}

function readSettings(config: ConfigService) {
  return inspectMailSettings((key) => config.get<string>(key)).settings;
}
