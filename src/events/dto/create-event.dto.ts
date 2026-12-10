import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsString, IsOptional, IsBoolean, IsDateString, IsIn, IsInt, Min, MinLength } from 'class-validator';
import { PASSION_SLUGS } from '../../common/passion-slugs';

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
