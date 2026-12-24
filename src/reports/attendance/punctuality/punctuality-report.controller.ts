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
import { PunctualityReportType } from 'src/common/enum';
import { UserEntity } from 'src/database/entities/user.entity';
import {
  AvgWorkHoursFiltersDTO,
  AvgWorkHoursRequestDTO,
  AvgWorkHoursResponse,
  AvgWorkHoursResponseDTO,
} from './dto/avg-work-hours.dto';
import { AvgWorkHoursService } from './services/avg-work-hours.service';
import { ReportDownloadService } from '../../services/report-download.service';
import type { ReportFormat } from '../../report.types';

const ALLOWED_FORMATS: ReportFormat[] = ['pdf', 'xlsx'];

interface ReportConfig<F extends object> {
  title: string;
  filenameBase: string;
  filtersDto: new () => F;
  listAll: (companyId: string, loginUserId: string, dto: F) => Promise<Record<string, unknown>[]>;
}

@ApiTags('reports >> attendance >> punctuality')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/attendance/punctuality')
export class PunctualityReportController {
  private readonly _reports: Record<PunctualityReportType, ReportConfig<any>>;

  constructor(
    private readonly _avgWorkHours: AvgWorkHoursService,
    private readonly _download: ReportDownloadService,
  ) {
    this._reports = {
      [PunctualityReportType.AVG_WORK_HOURS]: {
        title: 'Average Work Hours',
        filenameBase: 'avg-work-hours',
        filtersDto: AvgWorkHoursFiltersDTO,
        listAll: (companyId, loginUserId, dto) =>
          this._avgWorkHours.listAll(companyId, loginUserId, dto) as unknown as Promise<
            Record<string, unknown>[]
          >,
      },
    };
  }

  @Get('avg-work-hours')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Average Work Hours Of Team Employees',
    description:
      'Average gross (total) and effective work hours per employee for the selected period, with the number of working days counted.',
  })
  @ApiOkResponse({ type: AvgWorkHoursResponseDTO })
  async avgWorkHours(
    @Query() dto: AvgWorkHoursRequestDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<AvgWorkHoursResponse> {
    res.locals.message = 'Record successfully found.';
    return this._avgWorkHours.list(req.user.company_id, req.user.user_id, dto);
  }

  @Get(':type/download')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Download the full punctuality report of the given type as a file' })
  @ApiParam({ name: 'type', enum: PunctualityReportType, enumName: 'PunctualityReportType' })
  @ApiQuery({ name: 'format', enum: ALLOWED_FORMATS, required: true })
  @ApiProduces(
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  async download(
    @Param('type') type: PunctualityReportType,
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

  private getConfig(type: PunctualityReportType): ReportConfig<any> {
    const cfg = this._reports[type];
    if (!cfg) {
      throw new BadRequestException(
        `type must be one of: ${Object.values(PunctualityReportType).join(', ')}`,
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
