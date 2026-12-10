import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsDateString, IsInt, IsString, Min, MinLength, ValidateIf } from 'class-validator';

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
}
