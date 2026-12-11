import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
export interface NotificationRecipient {
  company_id: string;
  user_id: string;
}
export interface PushMessage {
  title: string;
  body?: string;
  action_link?: string;
}
export class RegisterNotificationDeviceDto {
  @ApiProperty() @IsUUID() device_id: string;
  @ApiProperty() @IsString() @Length(20, 2048) @Matches(/^[!-~]+$/) token: string;
  @ApiProperty({ enum: ['web', 'android', 'ios'] })
  @IsIn(['web', 'android', 'ios'])
  platform: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 100) label?: string;
}
export class NotificationPageDto {
  @ApiPropertyOptional({ default: 1 }) @Type(() => Number) @IsInt() @Min(1) page = 1;
  @ApiPropertyOptional({ default: 20 }) @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}
