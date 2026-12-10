import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UnauthorizedException,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReportingNotificationsService } from './reporting-notifications.service.js';
import { FirebaseProviderService } from './firebase-provider.service.js';
import { NotificationPageDto, RegisterNotificationDeviceDto } from './notification.dto.js';
@ApiTags('Reporting notifications')
@ApiBearerAuth()
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@Controller('api/me')
export class ReportingNotificationsController {
  constructor(
    private readonly notifications: ReportingNotificationsService,
    private readonly firebase: FirebaseProviderService,
  ) {}
  private async recipient(authorization?: string) {
    const recipient = await this.notifications.resolveRecipient(authorization);
    if (!recipient) throw new UnauthorizedException('A valid reporting user token is required.');
    return recipient;
  }
  @Get('notification-devices/status')
  @ApiOperation({ summary: 'Read reporting push availability' })
  @ApiOkResponse({ description: 'Push status' })
  async status(@Headers('authorization') authorization?: string) {
    await this.recipient(authorization);
    return { enabled: this.firebase.enabled() };
  }
  @Post('notification-devices')
  @HttpCode(200)
  @ApiOperation({ summary: 'Register this user’s device in reporting' })
  @ApiOkResponse({ description: 'Device metadata without token' })
  async register(
    @Body() dto: RegisterNotificationDeviceDto,
    @Headers('authorization') authorization?: string,
  ) {
    return this.notifications.register(await this.recipient(authorization), dto);
  }
  @Get('notification-devices')
  @ApiOperation({ summary: 'List this user’s reporting devices' })
  @ApiOkResponse({ description: 'Paginated device metadata' })
  async devices(
    @Query() query: NotificationPageDto,
    @Headers('authorization') authorization?: string,
  ) {
    return this.notifications.devices(await this.recipient(authorization), query.page, query.limit);
  }
  @Delete('notification-devices/:device_id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Revoke this user’s reporting device' })
  @ApiOkResponse({ description: 'Device revoked' })
  async revoke(
    @Param('device_id', ParseUUIDPipe) device_id: string,
    @Headers('authorization') authorization?: string,
  ) {
    await this.notifications.revoke(await this.recipient(authorization), device_id);
  }
  @Get('notifications')
  @ApiOperation({ summary: 'Read this user’s reporting inbox' })
  @ApiOkResponse({ description: 'Paginated notifications' })
  async inbox(
    @Query() query: NotificationPageDto,
    @Headers('authorization') authorization?: string,
  ) {
    return this.notifications.inbox(await this.recipient(authorization), query.page, query.limit);
  }
  @Patch('notifications/:notification_id/read')
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark a reporting notification as read' })
  @ApiOkResponse({ description: 'Read status saved' })
  async read(
    @Param('notification_id', ParseUUIDPipe) id: string,
    @Headers('authorization') authorization?: string,
  ) {
    await this.notifications.markRead(await this.recipient(authorization), id);
  }
}
