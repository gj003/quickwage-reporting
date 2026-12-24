import {
  BadRequestException,
  Controller,
  Get,
  Param,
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
import type { Request, Response } from 'express';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { JWT_AUTH_NAME } from 'src/config/swagger.config';
import { AttendanceReportType } from 'src/common/enum';
import { UserEntity } from 'src/database/entities/user.entity';
import {
  AttendanceExceptionFiltersDTO,
  AttendanceExceptionRequestDTO,
  AttendanceExceptionResponse,
  AttendanceExceptionResponseDTO,
} from './dto/attendance-exception.dto';
import {
  AttendanceSummaryFiltersDTO,
  AttendanceSummaryRequestDTO,
  AttendanceSummaryResponse,
  AttendanceSummaryResponseDTO,
} from './dto/attendance-summary.dto';
import { AttendanceExceptionListService } from './services/attendance-exception-list.service';
import { AttendanceSummaryService } from './services/attendance-summary.service';
import { ReportDownloadService } from '../services/report-download.service';
import type { ReportFormat } from '../report.types';

const ALLOWED_FORMATS: ReportFormat[] = ['pdf', 'xlsx'];

interface ReportConfig<F extends object> {
  title: string;
  filenameBase: string;
  filtersDto: new () => F;
  listAll: (companyId: string, loginUserId: string, dto: F) => Promise<Record<string, unknown>[]>;
}

@ApiTags('reports >> attendance')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/attendance')
export class AttendanceReportController {
  private readonly _reports: Record<AttendanceReportType, ReportConfig<any>>;

  constructor(
    private readonly _exceptionService: AttendanceExceptionListService,
    private readonly _summaryService: AttendanceSummaryService,
    private readonly _download: ReportDownloadService,
  ) {
    this._reports = {
      [AttendanceReportType.EXCEPTION_LOGS]: {
        title: 'Attendance Exception Logs',
        filenameBase: 'attendance-exception-logs',
        filtersDto: AttendanceExceptionFiltersDTO,
        listAll: (companyId, loginUserId, dto) =>
          this._exceptionService.listAll(companyId, loginUserId, dto) as unknown as Promise<
            Record<string, unknown>[]
          >,
      },
      [AttendanceReportType.SUMMARY]: {
        title: 'Attendance Summary',
        filenameBase: 'attendance-summary',
        filtersDto: AttendanceSummaryFiltersDTO,
        listAll: (companyId, loginUserId, dto) =>
          this._summaryService.listAll(companyId, loginUserId, dto) as unknown as Promise<
            Record<string, unknown>[]
          >,
      },
    };
  }

  @Get('exception-logs')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Attendance Exception Logs Of Team Employees',
    description:
      'Attendance request exceptions (rejections, cancellations, IP/geo restrictions, errors) for Adjustment, WFH/OD, Regularisation and Partial Day requests.',
  })
  @ApiOkResponse({ type: AttendanceExceptionResponseDTO })
  async exceptionLogs(
    @Query() dto: AttendanceExceptionRequestDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<AttendanceExceptionResponse> {
    res.locals.message = 'Record successfully found.';
    return this._exceptionService.list(req.user.company_id, req.user.user_id, dto);
  }

  @Get('summary')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Attendance Summary For Team Employees',
    description:
      'Per-employee attendance summary for the selected date range: present/absent days, break duration, paid/unpaid/penalized leaves, weekly offs, holidays, and days worked during week-offs/holidays.',
  })
  @ApiOkResponse({ type: AttendanceSummaryResponseDTO })
  async summary(
    @Query() dto: AttendanceSummaryRequestDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<AttendanceSummaryResponse> {
    res.locals.message = 'Record successfully found.';
    return this._summaryService.list(req.user.company_id, req.user.user_id, dto);
  }

  @Get(':type/download')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Download the full attendance report of the given type as a file' })
  @ApiParam({ name: 'type', enum: AttendanceReportType, enumName: 'AttendanceReportType' })
  @ApiQuery({ name: 'format', enum: ALLOWED_FORMATS, required: true })
  @ApiProduces(
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  async download(
    @Param('type') type: AttendanceReportType,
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

  private getConfig(type: AttendanceReportType): ReportConfig<any> {
    const cfg = this._reports[type];
    if (!cfg) {
      throw new BadRequestException(
        `type must be one of: ${Object.values(AttendanceReportType).join(', ')}`,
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
