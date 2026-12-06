import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class CreateEventMessageDto {
  @ApiProperty({
    example: 'On se retrouve devant l’entrée.',
    description: 'Texte du message, 1 à 500 caractères après trim',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  body: string;
}
