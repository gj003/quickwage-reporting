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
import type { Request, Response } from 'express';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { JWT_AUTH_NAME } from 'src/config/swagger.config';
import { UserEntity } from 'src/database/entities/user.entity';
import {
  LeaveReportFilterOptionDTO,
  LeaveReportFilterSearchDTO,
} from './dto/leave-report-filter.dto';
import { BusinessUnitFilterService } from './services/filters/business-unit-filter.service';
import { DepartmentFilterService } from './services/filters/department-filter.service';
import { LeavePlanFilterService } from './services/filters/leave-plan-filter.service';
import { LeaveTypeFilterService } from './services/filters/leave-type-filter.service';
import { LocationFilterService } from './services/filters/location-filter.service';

@ApiTags('reports >> leaves >> filters')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/leaves/filters')
@UseGuards(JwtAuthGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class LeaveReportFilterController {
  constructor(
    private readonly _departments: DepartmentFilterService,
    private readonly _businessUnits: BusinessUnitFilterService,
    private readonly _locations: LocationFilterService,
    private readonly _leavePlans: LeavePlanFilterService,
    private readonly _leaveTypes: LeaveTypeFilterService,
  ) {}

  @Get('departments')
  @ApiOperation({ summary: 'Search departments by id/name for the logged-in user company.' })
  @ApiOkResponse({ type: LeaveReportFilterOptionDTO, isArray: true })
  async departments(
    @Query() dto: LeaveReportFilterSearchDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeaveReportFilterOptionDTO[]> {
    res.locals.message = 'Record successfully found.';
    return this._departments.search(req.user.company_id, dto);
  }

  @Get('business-units')
  @ApiOperation({ summary: 'Search business units by id/name for the logged-in user company.' })
  @ApiOkResponse({ type: LeaveReportFilterOptionDTO, isArray: true })
  async businessUnits(
    @Query() dto: LeaveReportFilterSearchDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeaveReportFilterOptionDTO[]> {
    res.locals.message = 'Record successfully found.';
    return this._businessUnits.search(req.user.company_id, dto);
  }

  @Get('locations')
  @ApiOperation({ summary: 'Search work locations by id/name for the logged-in user company.' })
  @ApiOkResponse({ type: LeaveReportFilterOptionDTO, isArray: true })
  async locations(
    @Query() dto: LeaveReportFilterSearchDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeaveReportFilterOptionDTO[]> {
    res.locals.message = 'Record successfully found.';
    return this._locations.search(req.user.company_id, dto);
  }

  @Get('leave-plans')
  @ApiOperation({
    summary: 'Search company leave plans by id/name for the logged-in user company.',
  })
  @ApiOkResponse({ type: LeaveReportFilterOptionDTO, isArray: true })
  async leavePlans(
    @Query() dto: LeaveReportFilterSearchDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeaveReportFilterOptionDTO[]> {
    res.locals.message = 'Record successfully found.';
    return this._leavePlans.search(req.user.company_id, dto);
  }

  @Get('leave-types')
  @ApiOperation({
    summary: 'Search company leave types by id/name for the logged-in user company.',
  })
  @ApiOkResponse({ type: LeaveReportFilterOptionDTO, isArray: true })
  async leaveTypes(
    @Query() dto: LeaveReportFilterSearchDTO,
    @Req() req: Request & { user: UserEntity },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LeaveReportFilterOptionDTO[]> {
    res.locals.message = 'Record successfully found.';
    return this._leaveTypes.search(req.user.company_id, dto);
  }
}
