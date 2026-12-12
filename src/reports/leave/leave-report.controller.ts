import {
  Controller,
  Get,
  Query,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { JWT_AUTH_NAME } from 'src/config/swagger.config';
import { UserEntity } from 'src/database/entities/user.entity';
import {
  LeaveReportRequestDTO,
  LeaveReportResponse,
  LeaveReportResponseDTO,
} from './dto/leave-report.dto';
import type { Request, Response } from 'express';
import { RejectedLeaveListService } from './services/rejected-leave-list.service';

@ApiTags('reports >> leaves')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/leaves')
export class LeaveReportController {
  constructor(private readonly _rejectedService: RejectedLeaveListService) {}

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
}
