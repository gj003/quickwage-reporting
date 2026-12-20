import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
  Validate,
  ValidateIf,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

export class BaseAPIResponseDTO {
  @ApiProperty({
    description: 'HTTP status code of the response',
    example: faker.helpers.arrayElement([200, 201, 204]),
  })
  statusCode: number;

  @ApiProperty({
    description: 'Indicates whether the request succeeded',
    example: true,
  })
  status: boolean;

  @ApiProperty({
    description: 'Response payload returned by the endpoint',
    nullable: true,
  })
  response: any;

  @ApiProperty({
    description: 'Human readable message describing the result',
    example: 'Success',
  })
  message: string;

  @ApiProperty({
    description: 'ISO-8601 timestamp of when the response was generated',
    example: faker.date.recent().toISOString(),
  })
  timestamp: string;
}

export class SuccessResponseDTO extends BaseAPIResponseDTO {
  @ApiProperty({
    description: 'HTTP status code of the successful response',
    example: faker.helpers.arrayElement([200, 201, 204]),
  })
  declare statusCode: number;

  @ApiProperty({
    description: 'Always true for a successful response',
    example: true,
  })
  declare status: boolean;

  @ApiProperty({
    description: 'Human readable message describing the successful result',
    example: 'Success',
  })
  declare message: string;
}

export class ErrorResponseDTO extends BaseAPIResponseDTO {
  @ApiProperty({
    description: 'HTTP status code of the error response',
    example: faker.helpers.arrayElement([400, 401, 403, 404, 500]),
  })
  declare statusCode: number;

  @ApiProperty({
    description: 'Always false for an error response',
    example: false,
  })
  declare status: boolean;

  @ApiProperty({
    description: 'Optional error payload with additional context',
    example: null,
    nullable: true,
  })
  declare response: any;

  @ApiProperty({
    description: 'Human readable error message',
    example: 'Invalid credentials.',
  })
  declare message: string;
}

export class PaginationRequestDTO {
  @ApiPropertyOptional({
    description: 'Page number (1-indexed) used to paginate the result set',
    default: 1,
    example: faker.number.int({ min: 1, max: 10 }),
  })
  @Transform(({ value }) =>
    value === undefined || value === null || value === '' ? 1 : Number(value),
  )
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({
    description: 'Number of records to return per page',
    default: 10,
    example: faker.helpers.arrayElement([10, 20, 50, 100]),
  })
  @Transform(({ value }) =>
    value === undefined || value === null || value === '' ? 10 : Number(value),
  )
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  limit: number = 10;

  @ApiPropertyOptional({
    description:
      'Free-text search term used to filter records by a human-readable field such as name, email, employee code or similar identifier. Case-insensitive partial match',
    type: 'string',
    example: faker.person.firstName(),
  })
  @IsOptional()
  @IsString()
  search?: string;

  /** Calculates number of records to skip */
  get skip(): number {
    return (this.page - 1) * this.limit;
  }
}

class PaginatedResponse {
  @ApiProperty({
    description: 'List of records for the current page',
    type: [Object],
  })
  list: object[];

  @ApiProperty({
    description: 'Total number of records across all pages',
    example: faker.number.int({ min: 0, max: 10_000 }),
  })
  total: number;

  @ApiProperty({
    description: 'Current page number',
    example: faker.number.int({ min: 1, max: 10 }),
  })
  page: number;

  @ApiProperty({
    description: 'Records per page',
    example: faker.helpers.arrayElement([10, 20, 50, 100]),
  })
  limit: number;

  @ApiProperty({
    description: 'Total number of pages',
    example: faker.number.int({ min: 1, max: 100 }),
  })
  pages: number;
}

export class PaginatedResponseDTO extends SuccessResponseDTO {
  @ApiProperty({
    description: 'Response payload returned by the endpoint',
    nullable: true,
    type: PaginatedResponse,
  })
  declare response: PaginatedResponse;
}

@ValidatorConstraint({ name: 'ToDateNotBeforeFromDate', async: false })
export class ToDateNotBeforeFromDateConstraint implements ValidatorConstraintInterface {
  validate(toDate: unknown, args: ValidationArguments): boolean {
    const obj = args.object as { from_date?: string };
    if (!obj.from_date || !toDate || typeof toDate !== 'string') return true;
    return toDate >= obj.from_date;
  }

  defaultMessage(): string {
    return 'to_date must be greater than or equal to from_date';
  }
}

export class PaginationWithDateRangeDTO extends PaginationRequestDTO {
  @ApiPropertyOptional({
    description: 'Inclusive start date of the filter range in YYYY-MM-DD format',
    example: faker.date.past({ years: 1 }).toISOString().slice(0, 10),
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from_date must be in YYYY-MM-DD format' })
  from_date?: string;

  @ApiPropertyOptional({
    description:
      'Inclusive end date of the filter range in YYYY-MM-DD format. Must be greater than or equal to from_date when from_date is provided',
    example: faker.date.recent({ days: 30 }).toISOString().slice(0, 10),
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to_date must be in YYYY-MM-DD format' })
  @ValidateIf((o: PaginationWithDateRangeDTO) => !!o.from_date && !!o.to_date)
  @Validate(ToDateNotBeforeFromDateConstraint)
  to_date?: string;
}
