import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUrl, MaxLength, ValidateIf } from 'class-validator';

export const MAX_MEDIA_URL_LENGTH = 2048;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

const httpsUrl = (field: string) => [
  Transform(trim),
  IsString({ message: `${field} doit être une chaîne` }),
  MaxLength(MAX_MEDIA_URL_LENGTH, { message: `${field} ne peut pas dépasser ${MAX_MEDIA_URL_LENGTH} caractères` }),
  IsUrl(
    { protocols: ['https'], require_protocol: true, require_tld: true },
    { message: `${field} doit être une URL https` },
  ),
];

/** Création : champ facultatif, absent ou null = pas de média. */
export function OptionalHttpsUrl(field: string) {
  return applyDecorators(IsOptional(), ...httpsUrl(field));
}

/** Modification : absent = inchangé, null = supprime le média. */
export function NullableHttpsUrl(field: string) {
  return applyDecorators(
    ValidateIf((_, value) => value !== undefined && value !== null),
    ...httpsUrl(field),
  );
}
