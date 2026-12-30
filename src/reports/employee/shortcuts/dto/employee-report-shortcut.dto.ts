import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, Matches } from 'class-validator';
import { PaginatedResponseDTO, SuccessResponseDTO } from 'src/common/classes/pagination.dto';
import {
  CustomReportPageRequestDTO,
  PageDTO,
} from '../../custom/dto/employee-custom-report.dto.js';

const KEY_EXAMPLE = 'birthday-report';

/**
 * A report's id on the Reports page. Some of those reports don't run on this
 * service, so only the shape of a built-in id is checked.
 */
export class EmployeeReportShortcutParamsDTO {
  @ApiProperty({ example: KEY_EXAMPLE, description: 'Built-in report id, or custom-{uuid}.' })
  @Matches(/^[a-z0-9][a-z0-9-]{0,79}$/, { message: 'report_key must be a report id' })
  report_key: string;
}

export class SetEmployeeReportFavouriteDTO {
  @ApiProperty({ example: true })
  @IsBoolean()
  is_favourite: boolean;
}

export class EmployeeReportShortcutListRequestDTO extends CustomReportPageRequestDTO {
  @ApiPropertyOptional({ example: true, description: 'Only favourites, or only the others.' })
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  is_favourite?: boolean;
}

export class EmployeeReportShortcutDTO {
  @ApiProperty({ example: KEY_EXAMPLE }) report_key: string;
  @ApiProperty({ example: true }) is_favourite: boolean;
  @ApiProperty({ type: Date, nullable: true, example: faker.date.recent().toISOString() })
  last_used_at: Date | null;
}

export class EmployeeReportShortcutPage extends PageDTO {
  @ApiProperty({ type: [EmployeeReportShortcutDTO] }) list: EmployeeReportShortcutDTO[];
}

export class EmployeeReportShortcutListResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: EmployeeReportShortcutPage }) declare response: EmployeeReportShortcutPage;
}

export class EmployeeReportShortcutResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: EmployeeReportShortcutDTO }) declare response: EmployeeReportShortcutDTO;
}
