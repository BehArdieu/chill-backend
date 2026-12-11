import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class CheckInDto {
  @ApiProperty({ description: 'Jeton QR signé du billet' })
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  token: string;
}
