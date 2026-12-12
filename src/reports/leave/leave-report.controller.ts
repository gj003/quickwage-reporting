import {
  BadRequestException,
  Controller,
  Get,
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
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { JWT_AUTH_NAME } from 'src/config/swagger.config';
import { UserEntity } from 'src/database/entities/user.entity';
import {
  LeaveReportFiltersDTO,
  LeaveReportRequestDTO,
  LeaveReportResponse,
  LeaveReportResponseDTO,
} from './dto/leave-report.dto';
import type { Request, Response } from 'express';
import { RejectedLeaveListService } from './services/rejected-leave-list.service';
import { ReportDownloadService } from '../services/report-download.service';
import { ReportEmailService, type EmailReportResult } from '../services/report-email.service';
import type { ReportFormat } from '../report.types';

const ALLOWED_FORMATS: ReportFormat[] = ['pdf', 'xlsx'];
const REPORT_TITLE = 'Rejected Leave Applications';
const REPORT_FILENAME_BASE = 'rejected-leaves';

@ApiTags('reports >> leaves')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/leaves')
export class LeaveReportController {
  constructor(
    private readonly _rejectedService: RejectedLeaveListService,
    private readonly _download: ReportDownloadService,
    private readonly _email: ReportEmailService,
  ) {}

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
    return this._rejectedService.list(req.user.company_id, dto);
  }

  @Get('rejected/download')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({ summary: 'Download the full rejected-leave report as a file' })
  @ApiQuery({ name: 'format', enum: ALLOWED_FORMATS, required: true })
  @ApiProduces(
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  async download(
    @Query('format') format: ReportFormat,
    @Query() dto: LeaveReportFiltersDTO,
    @Req() req: Request & { user: UserEntity },
    @Res() res: Response,
  ): Promise<void> {
    this.assertFormat(format);
    const rows = await this._rejectedService.listAll(req.user.company_id, dto);
    await this._download.send(res, rows as unknown as Record<string, unknown>[], {
      format,
      title: REPORT_TITLE,
      filename: `${REPORT_FILENAME_BASE}-${new Date().toISOString().slice(0, 10)}`,
    });
  }

  @Post('rejected/email')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({ summary: 'Email the full rejected-leave report to the logged-in user' })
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
    @Query('format') format: ReportFormat,
    @Query() dto: LeaveReportFiltersDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<EmailReportResult> {
    this.assertFormat(format);
    const rows = await this._rejectedService.listAll(req.user.company_id, dto);
    res.locals.message = 'Report emailed successfully.';
    return this._email.send(req.user.email, rows as unknown as Record<string, unknown>[], {
      format,
      title: REPORT_TITLE,
      filename: `${REPORT_FILENAME_BASE}-${new Date().toISOString().slice(0, 10)}`,
      subject: `${REPORT_TITLE} report`,
    });
  }

  private assertFormat(format: ReportFormat): void {
    if (!ALLOWED_FORMATS.includes(format)) {
      throw new BadRequestException(`format must be one of: ${ALLOWED_FORMATS.join(', ')}`);
    }
  }
}
