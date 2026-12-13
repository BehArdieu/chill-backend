import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { storageNotConfigured, storageUnavailable } from './storage.errors';

export type StorageSettings = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl: string;
  region: string;
};

const REQUIRED_VARIABLES = [
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_PUBLIC_BASE_URL',
] as const;

/** Railway et les .env gardent parfois les guillemets collés avec la valeur. */
function cleanValue(raw: string | undefined) {
  return (raw ?? '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
}

function parseHttpUrl(raw: string): URL | null {
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

export type StorageInspection = {
  settings: StorageSettings | null;
  missing: string[];
  invalid: string[];
};

/**
 * Normalise les variables S3_* : guillemets, schéma absent, slash final, et un
 * nom de bucket collé à l'endpoint (avec forcePathStyle il serait doublé dans le chemin).
 * `invalid` ne liste que des noms de variables, jamais leurs valeurs.
 */
export function inspectStorageSettings(get: (key: string) => string | undefined): StorageInspection {
  const raw = Object.fromEntries(REQUIRED_VARIABLES.map((name) => [name, cleanValue(get(name))]));
  const missing = REQUIRED_VARIABLES.filter((name) => !raw[name]);
  const invalid: string[] = [];

  const endpoint = raw.S3_ENDPOINT ? parseHttpUrl(raw.S3_ENDPOINT) : null;
  if (raw.S3_ENDPOINT && !endpoint) {
    invalid.push('S3_ENDPOINT');
  }
  const publicBase = raw.S3_PUBLIC_BASE_URL ? parseHttpUrl(raw.S3_PUBLIC_BASE_URL) : null;
  if (raw.S3_PUBLIC_BASE_URL && (!publicBase || publicBase.protocol !== 'https:')) {
    invalid.push('S3_PUBLIC_BASE_URL');
  }

  if (missing.length > 0 || invalid.length > 0 || !endpoint || !publicBase) {
    return { settings: null, missing, invalid };
  }
  return {
    settings: {
      endpoint: endpoint.origin,
      bucket: raw.S3_BUCKET.replace(/^\/+|\/+$/g, ''),
      accessKeyId: raw.S3_ACCESS_KEY_ID,
      secretAccessKey: raw.S3_SECRET_ACCESS_KEY,
      publicBaseUrl: publicBase.href.replace(/\/+$/, ''),
      region: cleanValue(get('S3_REGION')) || 'auto',
    },
    missing,
    invalid,
  };
}

export function readStorageSettings(get: (key: string) => string | undefined): StorageSettings | null {
  return inspectStorageSettings(get).settings;
}

/** Résumé sans secret d'une erreur du SDK : nom, code HTTP, code réseau. */
export function describeStorageError(error: unknown) {
  if (!(error instanceof Error)) {
    return 'erreur inconnue';
  }
  const meta = (error as { $metadata?: { httpStatusCode?: number } }).$metadata;
  const code = (error as { code?: string }).code;
  return [
    `name=${error.name}`,
    meta?.httpStatusCode ? `http=${meta.httpStatusCode}` : null,
    code ? `code=${code}` : null,
    `message=${error.message}`,
  ].filter(Boolean).join(' ');
}

export function publicObjectUrl(publicBaseUrl: string, key: string) {
  return `${publicBaseUrl.replace(/\/+$/, '')}/${key}`;
}

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private client: S3Client | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const { settings, missing, invalid } = inspectStorageSettings((key) => this.config.get<string>(key));
    if (settings) {
      this.logger.log(`Stockage images prêt : bucket=${settings.bucket} endpoint=${settings.endpoint} public=${settings.publicBaseUrl} region=${settings.region}`);
      return;
    }
    this.logger.warn(
      `Stockage images NON configuré (POST /uploads/event-image répondra 503). Variables manquantes : ${missing.join(', ') || 'aucune'}. Variables invalides : ${invalid.join(', ') || 'aucune'}.`,
    );
  }

  isConfigured() {
    return this.settings() !== null;
  }

  assertConfigured() {
    if (!this.settings()) {
      throw storageNotConfigured();
    }
  }

  async put(key: string, body: Buffer, contentType: string): Promise<string> {
    const settings = this.settings();
    if (!settings) {
      throw storageNotConfigured();
    }
    try {
      await this.s3(settings).send(
        new PutObjectCommand({
          Bucket: settings.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
    } catch (error) {
      this.logger.error(`Échec de l'envoi vers le stockage (bucket=${settings.bucket}) : ${describeStorageError(error)}`);
      throw storageUnavailable();
    }
    return publicObjectUrl(settings.publicBaseUrl, key);
  }

  private settings() {
    return readStorageSettings((key) => this.config.get<string>(key));
  }

  private s3(settings: StorageSettings) {
    if (!this.client) {
      this.client = new S3Client({
        endpoint: settings.endpoint,
        region: settings.region,
        forcePathStyle: true,
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
        credentials: {
          accessKeyId: settings.accessKeyId,
          secretAccessKey: settings.secretAccessKey,
        },
      });
    }
    return this.client;
  }
}
