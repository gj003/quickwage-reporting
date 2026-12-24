import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export enum LeaveScheduleFrequency {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
}

const TIME_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class UpsertLeaveScheduleDTO {
  @ApiProperty({ example: 'Weekly rejected leaves', maxLength: 150 })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  schedule_name: string;

  @ApiProperty({ enum: LeaveScheduleFrequency })
  @IsEnum(LeaveScheduleFrequency)
  frequency: LeaveScheduleFrequency;

  @ApiProperty({ example: '09:30', description: 'Local send time HH:mm (24h) in time_zone.' })
  @IsString()
  @Matches(TIME_HHMM, { message: 'time must be HH:mm (24h)' })
  time: string;

  @ApiProperty({ example: 'Asia/Kolkata', description: 'IANA time zone.' })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  time_zone: string;

  @ApiProperty({ type: [String], example: ['user1@example.com'], maxLength: 100 })
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsEmail({}, { each: true, message: 'recipients must be valid email addresses' })
  recipients: string[];

  @ApiPropertyOptional({ type: [String], example: ['cc1@example.com'], maxLength: 100 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsEmail({}, { each: true, message: 'cc must be valid email addresses' })
  cc?: string[];

  @ApiProperty({ example: 'Weekly rejected leaves report', maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  email_subject: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  email_note?: string;
}

export class LeaveScheduleResponseDTO {
  @ApiProperty() leave_report_schedule_id: string;
  @ApiProperty() company_id: string;
  @ApiProperty() leave_report_type: string;
  @ApiProperty() schedule_name: string;
  @ApiProperty({ enum: LeaveScheduleFrequency }) frequency: LeaveScheduleFrequency;
  @ApiProperty() time: string;
  @ApiProperty() time_zone: string;
  @ApiProperty({ type: [String] }) recipients: string[];
  @ApiProperty({ type: [String] }) cc: string[];
  @ApiProperty() email_subject: string;
  @ApiPropertyOptional({ nullable: true }) email_note?: string | null;
  @ApiProperty() created_by: string;
  @ApiPropertyOptional({ nullable: true }) updated_by?: string | null;
  @ApiProperty() created_at: Date;
  @ApiProperty() updated_at: Date;
}
