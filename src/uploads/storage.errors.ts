import { HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';

export function storageNotConfigured(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    success: false,
    code: 'storage_not_configured',
    message: 'Le stockage des images n’est pas configuré sur ce serveur.',
  });
}

export function storageUnavailable(): HttpException {
  return new HttpException(
    {
      success: false,
      code: 'storage_unavailable',
      message: 'Le stockage des images est momentanément indisponible.',
    },
    HttpStatus.BAD_GATEWAY,
  );
}
