import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { JWT_AUTH_NAME } from 'src/config/swagger.config';
import { UserEntity } from 'src/database/entities/user.entity';
import {
  LeaveReportFiltersDTO,
  LeaveReportRequestDTO,
  LeaveReportResponse,
  LeaveReportResponseDTO,
} from './dto/leave-report.dto';
import {
  LeaveCarryoverFiltersDTO,
  LeaveCarryoverRequestDTO,
  LeaveCarryoverResponse,
  LeaveCarryoverResponseDTO,
} from './dto/leave-carryover.dto';
import {
  LeaveBalanceFiltersDTO,
  LeaveBalanceRequestDTO,
  LeaveBalanceResponse,
  LeaveBalanceResponseDTO,
} from './dto/leave-balance.dto';
import {
  LeaveRequestFiltersDTO,
  LeaveRequestRequestDTO,
  LeaveRequestResponse,
  LeaveRequestResponseDTO,
} from './dto/leave-request.dto';
import {
  HourlyLeaveRequestFiltersDTO,
  HourlyLeaveRequestRequestDTO,
  HourlyLeaveRequestResponse,
  HourlyLeaveRequestResponseDTO,
} from './dto/hourly-leave-request.dto';
import {
  LeaveExpiryFiltersDTO,
  LeaveExpiryRequestDTO,
  LeaveExpiryResponse,
  LeaveExpiryResponseDTO,
} from './dto/leave-expiry.dto';
import {
  CompOffRequestFiltersDTO,
  CompOffRequestRequestDTO,
  CompOffRequestResponse,
  CompOffRequestResponseDTO,
} from './dto/compoff-request.dto';
import type { Request, Response } from 'express';
import { RejectedLeaveListService } from './services/rejected-leave-list.service';
import { LeaveCarryoverListService } from './services/leave-carryover-list.service';
import { LeaveBalanceListService } from './services/leave-balance-list.service';
import { LeaveRequestListService } from './services/leave-request-list.service';
import { HourlyLeaveRequestListService } from './services/hourly-leave-request-list.service';
import { LeaveExpiryListService } from './services/leave-expiry-list.service';
import { CompOffRequestListService } from './services/compoff-request-list.service';
import { ReportDownloadService } from '../services/report-download.service';
import { ReportEmailService, type EmailReportResult } from '../services/report-email.service';
import type { ReportFormat } from '../report.types';

const ALLOWED_FORMATS: ReportFormat[] = ['pdf', 'xlsx'];

export enum LeaveReportType {
  REJECTED = 'rejected',
  CARRYOVERS = 'carryovers',
  BALANCE = 'balance',
  REQUESTS = 'requests',
  HOURLY_REQUESTS = 'hourly-requests',
  EXPIRY = 'expiry',
  COMPOFF_REQUESTS = 'compoff-requests',
}

interface ReportConfig<F extends object> {
  title: string;
  filenameBase: string;
  filtersDto: new () => F;
  listAll: (companyId: string, loginUserId: string, dto: F) => Promise<Record<string, unknown>[]>;
}

@ApiTags('reports >> leaves')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/leaves')
export class LeaveReportController {
  private readonly _reports: Record<LeaveReportType, ReportConfig<any>>;

  constructor(
    private readonly _rejectedService: RejectedLeaveListService,
    private readonly _carryoverService: LeaveCarryoverListService,
    private readonly _balanceService: LeaveBalanceListService,
    private readonly _requestService: LeaveRequestListService,
    private readonly _hourlyRequestService: HourlyLeaveRequestListService,
    private readonly _expiryService: LeaveExpiryListService,
    private readonly _compOffService: CompOffRequestListService,
    private readonly _download: ReportDownloadService,
    private readonly _email: ReportEmailService,
  ) {
    this._reports = {
      [LeaveReportType.REJECTED]: {
        title: 'Rejected Leave Applications',
        filenameBase: 'rejected-leaves',
        filtersDto: LeaveReportFiltersDTO,
        listAll: (companyId, loginUserId, dto) =>
          this._rejectedService.listAll(companyId, loginUserId, dto) as unknown as Promise<
            Record<string, unknown>[]
          >,
      },
      [LeaveReportType.CARRYOVERS]: {
        title: 'Team Employees Leave Carryovers',
        filenameBase: 'leave-carryovers',
        filtersDto: LeaveCarryoverFiltersDTO,
        listAll: (companyId, loginUserId, dto) =>
          this._carryoverService.listAll(companyId, loginUserId, dto) as unknown as Promise<
            Record<string, unknown>[]
          >,
      },
      [LeaveReportType.BALANCE]: {
        title: 'Team Employees Leave Balance',
        filenameBase: 'leave-balance',
        filtersDto: LeaveBalanceFiltersDTO,
        listAll: (companyId, loginUserId, dto) =>
          this._balanceService.listAll(companyId, loginUserId, dto) as unknown as Promise<
            Record<string, unknown>[]
          >,
      },
      [LeaveReportType.REQUESTS]: {
        title: 'Team Employees Leave Requests',
        filenameBase: 'leave-requests',
        filtersDto: LeaveRequestFiltersDTO,
        listAll: (companyId, loginUserId, dto) =>
          this._requestService.listAll(companyId, loginUserId, dto) as unknown as Promise<
            Record<string, unknown>[]
          >,
      },
      [LeaveReportType.HOURLY_REQUESTS]: {
        title: 'Team Hourly Leave Detailed Requests',
        filenameBase: 'hourly-leave-requests',
        filtersDto: HourlyLeaveRequestFiltersDTO,
        listAll: (companyId, loginUserId, dto) =>
          this._hourlyRequestService.listAll(companyId, loginUserId, dto) as unknown as Promise<
            Record<string, unknown>[]
          >,
      },
      [LeaveReportType.EXPIRY]: {
        title: 'Team Leave/Compensatory-Off Expiry Report',
        filenameBase: 'leave-expiry',
        filtersDto: LeaveExpiryFiltersDTO,
        listAll: (companyId, loginUserId, dto) =>
          this._expiryService.listAll(companyId, loginUserId, dto) as unknown as Promise<
            Record<string, unknown>[]
          >,
      },
      [LeaveReportType.COMPOFF_REQUESTS]: {
        title: 'Team Employees Compensatory Off Requests',
        filenameBase: 'compoff-requests',
        filtersDto: CompOffRequestFiltersDTO,
        listAll: (companyId, loginUserId, dto) =>
          this._compOffService.listAll(companyId, loginUserId, dto) as unknown as Promise<
            Record<string, unknown>[]
          >,
      },
    };
  }

  @Get('rejected')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Leave Exception Logs Of Team Employees',
    description: 'This report only includes exceptions that might have occurred in last 30 days..',
  })
  @ApiOkResponse({ type: LeaveReportResponseDTO })
  async rejected(
    @Query() dto: LeaveReportRequestDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeaveReportResponse> {
    res.locals.message = 'Record successfully found.';
    return this._rejectedService.list(req.user.company_id, req.user.user_id, dto);
  }

  @Get('carryovers')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Team Employees Leave Carryovers',
    description:
      'Leave carry-forward summary for employees on the selected leave plan and calendar year.',
  })
  @ApiOkResponse({ type: LeaveCarryoverResponseDTO })
  async carryovers(
    @Query() dto: LeaveCarryoverRequestDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeaveCarryoverResponse> {
    res.locals.message = 'Record successfully found.';
    return this._carryoverService.list(req.user.company_id, req.user.user_id, dto);
  }

  @Get('balance')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Team Employees Leave Balance',
    description: 'Leave balances of employees for the selected leave plan and year-to-date.',
  })
  @ApiOkResponse({ type: LeaveBalanceResponseDTO })
  async balance(
    @Query() dto: LeaveBalanceRequestDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeaveBalanceResponse> {
    res.locals.message = 'Record successfully found.';
    return this._balanceService.list(req.user.company_id, req.user.user_id, dto);
  }

  @Get('requests')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Team Employees Leave Requests',
    description:
      'Leave applications of employees with their dates, duration, status and approval trail.',
  })
  @ApiOkResponse({ type: LeaveRequestResponseDTO })
  async requests(
    @Query() dto: LeaveRequestRequestDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeaveRequestResponse> {
    res.locals.message = 'Record successfully found.';
    return this._requestService.list(req.user.company_id, req.user.user_id, dto);
  }

  @Get('compoff-requests')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Team Employees Compensatory Off Requests',
    description:
      'Comp-off applications of employees with their dates, duration, status and last approval remark.',
  })
  @ApiOkResponse({ type: CompOffRequestResponseDTO })
  async compOffRequests(
    @Query() dto: CompOffRequestRequestDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<CompOffRequestResponse> {
    res.locals.message = 'Record successfully found.';
    return this._compOffService.list(req.user.company_id, req.user.user_id, dto);
  }

  @Get('expiry')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Team Leave/Compensatory-Off Expiry Report',
    description:
      'Leave and compensatory-off expiry summary for the selected leave plan and date range.',
  })
  @ApiOkResponse({ type: LeaveExpiryResponseDTO })
  async expiry(
    @Query() dto: LeaveExpiryRequestDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeaveExpiryResponse> {
    res.locals.message = 'Record successfully found.';
    return this._expiryService.list(req.user.company_id, req.user.user_id, dto);
  }

  @Get('hourly-requests')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Team Hourly Leave Detailed Requests',
    description:
      'Daily breakdown of employee hourly leave requests, with approval status, for the selected duration.',
  })
  @ApiOkResponse({ type: HourlyLeaveRequestResponseDTO })
  async hourlyRequests(
    @Query() dto: HourlyLeaveRequestRequestDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<HourlyLeaveRequestResponse> {
    res.locals.message = 'Record successfully found.';
    return this._hourlyRequestService.list(req.user.company_id, req.user.user_id, dto);
  }

  @Get(':type/download')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Download the full report of the given type as a file' })
  @ApiParam({ name: 'type', enum: LeaveReportType, enumName: 'LeaveReportType' })
  @ApiQuery({ name: 'format', enum: ALLOWED_FORMATS, required: true })
  @ApiProduces(
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  async download(
    @Param('type') type: LeaveReportType,
    @Query('format') format: ReportFormat,
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: Request & { user: UserEntity },
    @Res() res: Response,
  ): Promise<void> {
    const cfg = this.getConfig(type);
    this.assertFormat(format);
    const dto = await this.parseFilters(cfg, rawQuery);
    const rows = await cfg.listAll(req.user.company_id, req.user.user_id, dto);
    await this._download.send(res, rows, {
      format,
      title: cfg.title,
      filename: `${cfg.filenameBase}-${new Date().toISOString().slice(0, 10)}`,
    });
  }

  @Post(':type/email')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Email the full report of the given type to the logged-in user' })
  @ApiParam({ name: 'type', enum: LeaveReportType, enumName: 'LeaveReportType' })
  @ApiQuery({ name: 'format', enum: ALLOWED_FORMATS, required: true })
  @ApiOkResponse({
    description: 'Report sent.',
    schema: {
      type: 'object',
      properties: {
        sent_to: { type: 'string' },
        messageId: { type: 'string' },
        rows: { type: 'number' },
      },
    },
  })
  async email(
    @Param('type') type: LeaveReportType,
    @Query('format') format: ReportFormat,
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<EmailReportResult> {
    const cfg = this.getConfig(type);
    this.assertFormat(format);
    const dto = await this.parseFilters(cfg, rawQuery);
    const rows = await cfg.listAll(req.user.company_id, req.user.user_id, dto);
    res.locals.message = 'Report emailed successfully.';
    return this._email.send(req.user.email, rows, {
      format,
      title: cfg.title,
      filename: `${cfg.filenameBase}-${new Date().toISOString().slice(0, 10)}`,
      subject: `${cfg.title} report`,
    });
  }

  private getConfig(type: LeaveReportType): ReportConfig<any> {
    const cfg = this._reports[type];
    if (!cfg) {
      throw new BadRequestException(
        `type must be one of: ${Object.values(LeaveReportType).join(', ')}`,
      );
    }
    return cfg;
  }

  private async parseFilters<F extends object>(
    cfg: ReportConfig<F>,
    raw: Record<string, unknown>,
  ): Promise<F> {
    const { format: _format, ...rest } = raw;
    const dto = plainToInstance(cfg.filtersDto, rest, { enableImplicitConversion: true });
    const errors = await validate(dto as object, { whitelist: true });
    if (errors.length) {
      const messages = errors.flatMap((e) => Object.values(e.constraints ?? {}));
      throw new BadRequestException(messages.length ? messages : 'Invalid filters');
    }
    return dto;
  }

  private assertFormat(format: ReportFormat): void {
    if (!ALLOWED_FORMATS.includes(format)) {
      throw new BadRequestException(`format must be one of: ${ALLOWED_FORMATS.join(', ')}`);
    }
  }
}
