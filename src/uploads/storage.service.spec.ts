import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import { describeStorageError, inspectStorageSettings, publicObjectUrl, readStorageSettings, StorageService } from './storage.service';

const full: Record<string, string> = {
  S3_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
  S3_BUCKET: 'chill-media',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_PUBLIC_BASE_URL: 'https://pub-abc.r2.dev/',
};

describe('configuration du stockage', () => {
  it('lit les cinq variables, retire le slash final et prend la région auto par défaut', () => {
    expect(readStorageSettings((key) => full[key])).toEqual({
      endpoint: full.S3_ENDPOINT,
      bucket: 'chill-media',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
      publicBaseUrl: 'https://pub-abc.r2.dev',
      region: 'auto',
    });
    expect(readStorageSettings((key) => ({ ...full, S3_REGION: 'eu-west-3' })[key])?.region).toBe('eu-west-3');
  });

  it('renvoie null dès qu’une variable manque ou est vide', () => {
    for (const name of Object.keys(full)) {
      expect(readStorageSettings((key) => ({ ...full, [name]: '  ' })[key])).toBeNull();
      const { [name]: _removed, ...rest } = full;
      expect(readStorageSettings((key) => rest[key])).toBeNull();
    }
  });

  it('compose l’URL publique sans double slash', () => {
    expect(publicObjectUrl('https://pub-abc.r2.dev/', 'events/a/b.jpg')).toBe('https://pub-abc.r2.dev/events/a/b.jpg');
  });

  it('répond 503 storage_not_configured sans variables', async () => {
    const service = new StorageService({ get: () => undefined } as unknown as ConfigService);
    expect(service.isConfigured()).toBe(false);
    expect(() => service.assertConfigured()).toThrow(ServiceUnavailableException);
    await expect(service.put('k', Buffer.from('x'), 'image/png')).rejects.toMatchObject({
      response: { code: 'storage_not_configured' },
    });
  });

  it('corrige les saisies Railway courantes : guillemets, schéma absent, bucket collé à l’endpoint', () => {
    const messy: Record<string, string> = {
      S3_ENDPOINT: '"acc.r2.cloudflarestorage.com/chill-media/"',
      S3_BUCKET: ' "chill-media" ',
      S3_ACCESS_KEY_ID: ' key ',
      S3_SECRET_ACCESS_KEY: "'secret'",
      S3_PUBLIC_BASE_URL: 'pub-abc.r2.dev///',
      S3_REGION: '',
    };
    expect(readStorageSettings((key) => messy[key])).toEqual({
      endpoint: 'https://acc.r2.cloudflarestorage.com',
      bucket: 'chill-media',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
      publicBaseUrl: 'https://pub-abc.r2.dev',
      region: 'auto',
    });
  });

  it('nomme les variables manquantes ou invalides sans jamais exposer de valeur', () => {
    const broken = { ...full, S3_PUBLIC_BASE_URL: 'http://pub-abc.r2.dev', S3_ENDPOINT: 'http://', S3_BUCKET: '' };
    const result = inspectStorageSettings((key) => broken[key]);
    expect(result.settings).toBeNull();
    expect(result.missing).toEqual(['S3_BUCKET']);
    expect(result.invalid).toEqual(['S3_ENDPOINT', 'S3_PUBLIC_BASE_URL']);
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('résume une erreur du SDK sans secret', () => {
    const error = Object.assign(new Error('Access Denied'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } });
    expect(describeStorageError(error)).toBe('name=AccessDenied http=403 message=Access Denied');
    expect(describeStorageError('x')).toBe('erreur inconnue');
  });
});
