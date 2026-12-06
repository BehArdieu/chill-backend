import { ApiProperty } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsIn, IsString } from 'class-validator';

export const PASSION_SLUGS = [
  'sport',
  'musique',
  'jeux',
  'cuisine',
  'art',
  'lecture',
  'cinema',
  'voyage',
  'fitness',
  'photo',
] as const;

export class UpdatePassionsDto {
  @ApiProperty({
    example: ['sport', 'musique'],
    description: 'Liste de slugs qui remplace les passions actuelles',
    enum: PASSION_SLUGS,
    isArray: true,
  })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @IsIn(PASSION_SLUGS, { each: true })
  passions: string[];
}
