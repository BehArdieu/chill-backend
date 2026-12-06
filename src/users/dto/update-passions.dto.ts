import { ApiProperty } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsIn, IsString } from 'class-validator';
import { PASSION_SLUGS } from '../../common/passion-slugs';

export { PASSION_SLUGS };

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
