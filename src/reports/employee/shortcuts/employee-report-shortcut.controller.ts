import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions } from '../../../auth/auth.decorators.js';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard.js';
import { PermissionGuard, type AuthenticatedRequest } from '../../../auth/permission.guard.js';
import { JWT_AUTH_NAME } from '../../../config/swagger.config.js';
import type { ReportRequester } from '../../platform/dto/report-platform.dto';
import { EMPLOYEE_REPORT_PERMISSION } from '../employee-report-scope.js';
import {
  EmployeeReportShortcutListRequestDTO,
  EmployeeReportShortcutListResponseDTO,
  EmployeeReportShortcutParamsDTO,
  EmployeeReportShortcutResponseDTO,
  SetEmployeeReportFavouriteDTO,
} from './dto/employee-report-shortcut.dto.js';
import { EmployeeReportShortcutService } from './employee-report-shortcut.service.js';

const NOT_FOUND = 'The custom report was deleted, or it is private to another user.';

/** Tenancy and ownership always come from the verified token. */
const requester = (req: AuthenticatedRequest): ReportRequester => ({
  company_id: req.user!.company_id,
  user_id: req.user!.user_id,
  user: req.user,
});

@ApiTags('reports >> employees >> shortcuts')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/employees/shortcuts')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(EMPLOYEE_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the CORE_HR EXPORT permission.' })
export class EmployeeReportShortcutController {
  constructor(private readonly shortcuts: EmployeeReportShortcutService) {}

  @Get()
  @ApiOperation({
    summary: 'My favourite and recently used employee reports',
    description: 'Most recently used first; filter by is_favourite; search by report id.',
  })
  @ApiOkResponse({ type: EmployeeReportShortcutListResponseDTO })
  list(
    @Query() dto: EmployeeReportShortcutListRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = 'Record successfully found.';
    return this.shortcuts.list(requester(req), dto);
  }

  @Put(':report_key/favourite')
  @ApiOperation({ summary: 'Add a report to my favourites, or take it out' })
  @ApiOkResponse({ type: EmployeeReportShortcutResponseDTO })
  @ApiBadRequestResponse({ description: 'Not a report id.' })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async setFavourite(
    @Param() { report_key }: EmployeeReportShortcutParamsDTO,
    @Body() { is_favourite }: SetEmployeeReportFavouriteDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const shortcut = await this.shortcuts.setFavourite(requester(req), report_key, is_favourite);
    res.locals.message = is_favourite ? 'Added to favourites.' : 'Removed from favourites.';
    return shortcut;
  }

  @Post(':report_key/used')
  @HttpCode(200)
  @ApiOperation({ summary: 'Record that I just ran a report' })
  @ApiOkResponse({ type: EmployeeReportShortcutResponseDTO })
  @ApiBadRequestResponse({ description: 'Not a report id.' })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async markUsed(
    @Param() { report_key }: EmployeeReportShortcutParamsDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const shortcut = await this.shortcuts.markUsed(requester(req), report_key);
    res.locals.message = 'Recorded.';
    return shortcut;
  }
}
