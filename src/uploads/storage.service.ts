import { Injectable, Logger } from '@nestjs/common';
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

export function readStorageSettings(get: (key: string) => string | undefined): StorageSettings | null {
  const value = (key: string) => get(key)?.trim() ?? '';
  const endpoint = value('S3_ENDPOINT');
  const bucket = value('S3_BUCKET');
  const accessKeyId = value('S3_ACCESS_KEY_ID');
  const secretAccessKey = value('S3_SECRET_ACCESS_KEY');
  const publicBaseUrl = value('S3_PUBLIC_BASE_URL').replace(/\/+$/, '');
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey || !publicBaseUrl) {
    return null;
  }
  return {
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    publicBaseUrl,
    region: value('S3_REGION') || 'auto',
  };
}

export function publicObjectUrl(publicBaseUrl: string, key: string) {
  return `${publicBaseUrl.replace(/\/+$/, '')}/${key}`;
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private client: S3Client | null = null;

  constructor(private readonly config: ConfigService) {}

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
      this.logger.error(`Échec de l'envoi vers le stockage : ${error instanceof Error ? error.message : 'erreur inconnue'}`);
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
