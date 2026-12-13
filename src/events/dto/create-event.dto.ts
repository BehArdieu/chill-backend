import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsString, IsOptional, IsBoolean, IsDateString, IsIn, IsInt, Max, Min, MinLength } from 'class-validator';
import { PASSION_SLUGS } from '../../common/passion-slugs';
import { EVENT_CURRENCY, MAX_EVENT_PRICE_CENTS } from '../event-price';
import { OptionalHttpsUrl } from '../event-media';

export class CreateEventDto {
  @ApiProperty({ example: 'Exposition Art Contemporain', description: 'Titre de l\'événement' })
  @IsString()
  @MinLength(3)
  title: string;

  @ApiProperty({ 
    example: 'Découverte d\'œuvres d\'artistes émergents', 
    description: 'Description de l\'événement',
    required: false 
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({
    example: 'Art',
    description: 'Libellé legacy, optionnel. Dérivé de la passion s\'il est absent. Les anciens clients peuvent encore l\'envoyer.',
    required: false,
  })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiProperty({
    example: 'art',
    description: 'Passion associée',
    enum: PASSION_SLUGS,
  })
  @IsString()
  @IsIn(PASSION_SLUGS)
  passion: string;

  @ApiProperty({ 
    example: '2024-02-15T18:00:00Z', 
    description: 'Date et heure de début' 
  })
  @IsDateString()
  start_date: string;

  @ApiProperty({ 
    example: '2024-02-15T22:00:00Z', 
    description: 'Date et heure de fin',
    required: false 
  })
  @IsOptional()
  @IsDateString()
  end_date?: string;

  @ApiProperty({ 
    example: 'Galerie du Marais, 75004 Paris', 
    description: 'Adresse de l\'événement',
    required: false 
  })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiProperty({
    example: 50,
    description: 'Nombre maximum de participants, entier strictement positif',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  max_participants: number;

  @ApiProperty({
    example: 0,
    description: 'Prix du billet en centimes. 0 = gratuit. Maximum 100000 (1 000 euros).',
    required: false,
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'price_cents doit être un entier' })
  @Min(0, { message: 'price_cents doit être au moins 0' })
  @Max(MAX_EVENT_PRICE_CENTS, { message: 'price_cents ne peut pas dépasser 100000' })
  price_cents?: number;

  @ApiProperty({
    example: 'EUR',
    description: 'Devise ISO. EUR si le champ est absent.',
    required: false,
    default: 'EUR',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString({ message: 'currency doit être une chaîne' })
  @IsIn([EVENT_CURRENCY], { message: 'currency doit être EUR' })
  currency?: string;

  @ApiProperty({
    example: 'https://cdn.example.com/events/abc/photo.jpg',
    description: 'URL https de la photo, typiquement renvoyée par POST /uploads/event-image',
    required: false,
  })
  @OptionalHttpsUrl('image_url')
  image_url?: string;

  @ApiProperty({
    example: 'https://cdn.example.com/events/abc/teaser.mp4',
    description: 'URL https d\'une vidéo',
    required: false,
  })
  @OptionalHttpsUrl('video_url')
  video_url?: string;

  @ApiProperty({ 
    example: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 
    description: 'ID de la communauté',
    required: false 
  })
  @IsOptional()
  @IsString()
  community_id?: string;

  @ApiProperty({ 
    example: true, 
    description: 'Événement public',
    required: false 
  })
  @IsOptional()
  @IsBoolean()
  is_public?: boolean;
}
