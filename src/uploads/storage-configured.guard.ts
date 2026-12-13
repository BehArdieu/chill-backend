import { CanActivate, Injectable } from '@nestjs/common';
import { StorageService } from './storage.service';

/** Répond 503 avant de lire le corps multipart quand le stockage n'est pas configuré. */
@Injectable()
export class StorageConfiguredGuard implements CanActivate {
  constructor(private readonly storage: StorageService) {}

  canActivate() {
    this.storage.assertConfigured();
    return true;
  }
}
