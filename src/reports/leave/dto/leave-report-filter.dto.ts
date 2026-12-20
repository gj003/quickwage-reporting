import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class LeaveReportFilterSearchDTO {
  @ApiPropertyOptional({
    description: 'Case-insensitive match against the item name.',
    example: 'eng',
  })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  search?: string;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 25;
}

export class LeaveReportFilterOptionDTO {
  @ApiProperty()
  id: number;

  @ApiProperty()
  name: string;
}
