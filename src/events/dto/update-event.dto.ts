import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsString, Max, Min, MinLength, ValidateIf } from 'class-validator';
import { EVENT_CURRENCY, MAX_EVENT_PRICE_CENTS } from '../event-price';
import { NullableHttpsUrl } from '../event-media';

export class UpdateEventDto {
  @ApiPropertyOptional({
    example: '2026-12-15T18:00:00.000Z',
    description: 'Nouvelle date et heure de début, ISO 8601',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsDateString({}, { message: 'start_date doit être une date ISO' })
  start_date?: string;

  @ApiPropertyOptional({
    example: 'Galerie du Marais, 75004 Paris',
    description: 'Nouveau lieu, le même champ address qu’à la création',
  })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'address doit être une chaîne' })
  @MinLength(1, { message: 'address ne peut pas être vide' })
  address?: string;

  @ApiPropertyOptional({
    example: 12,
    description: 'Nouveau nombre de places, entier >= 1 et >= inscrits actuels',
  })
  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Number)
  @IsInt({ message: 'max_participants doit être un entier' })
  @Min(1, { message: 'max_participants doit être au moins 1' })
  max_participants?: number;

  @ApiPropertyOptional({
    example: 1500,
    description: 'Nouveau prix en centimes. 0 = gratuit. Refusé s’il y a déjà des participants.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Number)
  @IsInt({ message: 'price_cents doit être un entier' })
  @Min(0, { message: 'price_cents doit être au moins 0' })
  @Max(MAX_EVENT_PRICE_CENTS, { message: 'price_cents ne peut pas dépasser 100000' })
  price_cents?: number;

  @ApiPropertyOptional({
    example: 'EUR',
    description: 'Devise. EUR uniquement. Refusée s’il y a déjà des participants et que la valeur change.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString({ message: 'currency doit être une chaîne' })
  @IsIn([EVENT_CURRENCY], { message: 'currency doit être EUR' })
  currency?: string;

  @ApiPropertyOptional({
    example: 'https://cdn.example.com/events/abc/photo.jpg',
    description: 'Nouvelle photo (URL https). null supprime la photo.',
    nullable: true,
    type: String,
  })
  @NullableHttpsUrl('image_url')
  image_url?: string | null;

  @ApiPropertyOptional({
    example: 'https://cdn.example.com/events/abc/teaser.mp4',
    description: 'Nouvelle vidéo (URL https). null supprime la vidéo.',
    nullable: true,
    type: String,
  })
  @NullableHttpsUrl('video_url')
  video_url?: string | null;
}
