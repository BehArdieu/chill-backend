import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { REPORT_DETAILS_MAX, REPORT_REASONS, REPORT_TARGET_TYPES } from '../moderation';

export class CreateReportDto {
  @ApiProperty({ enum: REPORT_TARGET_TYPES })
  @IsIn(REPORT_TARGET_TYPES as unknown as string[])
  target_type: (typeof REPORT_TARGET_TYPES)[number];

  @ApiProperty({ description: 'Identifiant de l’événement, du message ou de l’utilisateur signalé' })
  // Les ids seed de prod (ex. 12345678-1234-…) sont des UUID Postgres valides,
  // mais hors variante RFC : `@IsUUID()` les refuse alors que le reste de l’API les accepte.
  @IsUUID('loose')
  target_id: string;

  @ApiProperty({ enum: REPORT_REASONS })
  @IsIn(REPORT_REASONS as unknown as string[])
  reason: (typeof REPORT_REASONS)[number];

  @ApiPropertyOptional({ description: `Précisions libres, ${REPORT_DETAILS_MAX} caractères maximum` })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(REPORT_DETAILS_MAX)
  details?: string;
}
