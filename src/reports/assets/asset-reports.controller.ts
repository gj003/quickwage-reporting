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
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions } from 'src/auth/auth.decorators';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard, type AuthenticatedRequest } from 'src/auth/permission.guard';
import { JWT_AUTH_NAME } from 'src/config/swagger.config';
import {
  AllAssetsResponseDTO,
  ASSET_REPORT_PERMISSION,
  AssetReportCatalogRequestDTO,
  AssetReportCatalogResponseDTO,
  AssetReportFilterOptionsResponseDTO,
  AssetReportRequestDTO,
  AssetReportType,
  AssetsByTypeResponseDTO,
  RecoveredAssetsResponseDTO,
} from './dto/asset-report.dto';
import { AssetReportService } from './asset-report.service';

const FOUND = 'Record successfully found.';
const MISSING_REQUIRED = 'A required filter is missing ("Please select … and click run").';

/**
 * Asset report catalog, filter options and runs (paginated JSON). Columns,
 * downloads (in-progress + notification), saved views and schedules are served
 * by the platform controller under the same path (see asset-reports.module.ts).
 */
@ApiTags('reports >> assets')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/assets')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(ASSET_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the ASSETS ASSET_REPORTS permission.' })
export class AssetReportsController {
  constructor(private readonly reports: AssetReportService) {}

  // --- catalog & filters ----------------------------------------------------------

  @Get()
  @ApiOperation({
    summary: 'Asset reports catalog',
    description:
      'Lists the asset reports with their filters, required filters, columns, download formats and whether each can be scheduled.',
  })
  @ApiOkResponse({ type: AssetReportCatalogResponseDTO })
  catalog(@Query() dto: AssetReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Asset report filter options',
    description:
      'Dropdown options: asset categories, asset types (with their category and custom-field columns), asset statuses, locations, employment statuses, warranty statuses and date presets.',
  })
  @ApiOkResponse({ type: AssetReportFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  // --- run reports (paginated JSON) -------------------------------------------------

  @Get(AssetReportType.ALL_ASSETS)
  @ApiOperation({
    summary: 'All Assets',
    description:
      'All assets grouped by category & asset type. Required: Asset Category, Asset Type. Filters: Asset Status, Asset Location, Employment Status, Warranty Status, Warranty Expires On, search, column_filters.',
  })
  @ApiOkResponse({ type: AllAssetsResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  allAssets(
    @Query() dto: AssetReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(AssetReportType.ALL_ASSETS, dto, req, res);
  }

  @Get(AssetReportType.ALL_ASSETS_IN_EACH_ASSET_TYPE)
  @ApiOperation({
    summary: 'All Assets in Each Asset Type',
    description:
      'All assets of the selected types with all fields: standard columns, then each custom field as a `cf_<name>` column. Required: Asset Categories, Asset Types. Filters: Asset Status, Asset Location, Warranty Status, Warranty Expires On, search, column_filters.',
  })
  @ApiOkResponse({ type: AssetsByTypeResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  allAssetsInEachAssetType(
    @Query() dto: AssetReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(AssetReportType.ALL_ASSETS_IN_EACH_ASSET_TYPE, dto, req, res);
  }

  @Get(AssetReportType.RECOVERED_ASSETS)
  @ApiOperation({
    summary: 'Recovered Assets',
    description:
      'Assets recovered from employees. Required: Asset Recovered On Date (recovered_preset or recovered_from + recovered_to). Filters: Asset Category, Asset Type, Asset Location, search, column_filters. Excel and PDF; not schedulable.',
  })
  @ApiOkResponse({ type: RecoveredAssetsResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  recoveredAssets(
    @Query() dto: AssetReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(AssetReportType.RECOVERED_ASSETS, dto, req, res);
  }

  private run(
    type: AssetReportType,
    dto: AssetReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
