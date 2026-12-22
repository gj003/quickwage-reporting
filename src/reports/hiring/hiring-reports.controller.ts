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
  ApiNotImplementedResponse,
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
  HIRING_REPORT_PERMISSION,
  HiringCatalogResponseDTO,
  HiringFilterOptionsResponseDTO,
  HiringInsightResponseDTO,
  HiringInsightType as T,
  HiringReportCatalogRequestDTO,
  HiringReportRequestDTO,
} from './dto/hiring-report.dto';
import { HiringReportService } from './hiring-report.service';

const FOUND = 'Record successfully found.';
const RESPONSE =
  ' Returns the statistics table page (`list`, `columns`, `total`, ...) and `insights`: the chart data and highlights over all matching rows.';
const FILTERS_CANDIDATES =
  ' Filters: Date Range (default last 3 months), Department, Job, Source, search.';
const FILTERS_ORG = ' Filters: Date Range (default last 3 months), Department, Job, search.';
const FILTERS_RECRUITER =
  ' Filters: Date Range (default last 3 months), Department, Job, Recruiter, search.';

/**
 * Hire > Home > Insights: the navigation catalog, filter options and one
 * endpoint per insight. Columns, downloads, saved views and schedules of the
 * statistics tables are served by the platform controller under the same
 * path (see hiring-reports.module.ts).
 */
@ApiTags('reports >> hiring')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/hiring')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(HIRING_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the RECRUITMENT VIEW_RECRUITMENT permission.' })
@ApiBadRequestResponse({
  description:
    'A filter the insight does not support, or a missing required filter (Recruiter for the Individual Recruiter Report).',
})
export class HiringReportsController {
  constructor(private readonly reports: HiringReportService) {}

  // --- catalog & filters ----------------------------------------------------------

  @Get()
  @ApiOperation({
    summary: 'Hiring insights catalog',
    description:
      'The insights navigation in order, grouped by `section` (Sourcing Efficiency, Organization Metrics, Recruiter Performance, Candidates), with filters, chart kind and table columns. Unavailable insights are listed with `available: false`.',
  })
  @ApiOkResponse({ type: HiringCatalogResponseDTO })
  catalog(@Query() dto: HiringReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Hiring insight filter options',
    description: 'Date presets, departments, jobs, recruiters and source names.',
  })
  @ApiOkResponse({ type: HiringFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  // --- Sourcing efficiency ----------------------------------------------------------

  @Get(T.APPLICATIONS_FROM_SOURCES)
  @ApiOperation({
    summary: 'Applications from sources',
    description: `Candidates added per source (Sourced / Hired donut), most and least sourced from, and sourcing statistics (hired conversion %, rejection %).${FILTERS_CANDIDATES}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  applicationsFromSources(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.APPLICATIONS_FROM_SOURCES, dto, req, res);
  }

  @Get(T.SOURCE_TO_HIRE_CONVERSION)
  @ApiOperation({
    summary: 'Source to hire conversion',
    description: `Per source: sourced, screened, interviewed, offered, hired and source-to-hire %.${FILTERS_CANDIDATES}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  sourceToHireConversion(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.SOURCE_TO_HIRE_CONVERSION, dto, req, res);
  }

  @Get(T.DIRECT_REJECTS_FROM_SOURCING_STAGE)
  @ApiOperation({
    summary: 'Direct rejects from sourcing stage',
    description: `Candidates archived without moving past the first stage, per source.${FILTERS_CANDIDATES}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  directRejectsFromSourcingStage(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.DIRECT_REJECTS_FROM_SOURCING_STAGE, dto, req, res);
  }

  @Get(T.CAREER_SITES_TRAFFIC)
  @ApiOperation({
    summary: 'Career sites traffic (not available)',
    description: 'HRMS does not record career site visits yet: always 501.',
  })
  @ApiNotImplementedResponse({ description: 'Career site visits are not recorded.' })
  careerSitesTraffic(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.CAREER_SITES_TRAFFIC, dto, req, res);
  }

  // --- Organization metrics ---------------------------------------------------------

  @Get(T.TIME_TO_HIRE)
  @ApiOperation({
    summary: 'Time to hire',
    description: `Days from being added to Hired, per job (line chart: average by month). Date Range is Hired On.${FILTERS_CANDIDATES}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  timeToHire(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.TIME_TO_HIRE, dto, req, res);
  }

  @Get(T.OPEN_POSITIONS)
  @ApiOperation({
    summary: 'Open positions',
    description: `Published and on-hold jobs with positions, hires and open positions (chart: by department). No date filter. Filters: Department, Job, Recruiter, search.${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  openPositions(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.OPEN_POSITIONS, dto, req, res);
  }

  @Get(T.HIRED_POSITIONS)
  @ApiOperation({
    summary: 'Hired positions',
    description: `Candidates hired in the period (chart: by department). Date Range is Hired On.${FILTERS_CANDIDATES}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  hiredPositions(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.HIRED_POSITIONS, dto, req, res);
  }

  @Get(T.OFFER_ACCEPTANCE_RATE)
  @ApiOperation({
    summary: 'Offer acceptance rate',
    description: `Released offers per job: accepted, declined, awaiting response, revoked and acceptance rate (donut: offer status).${FILTERS_ORG}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  offerAcceptanceRate(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.OFFER_ACCEPTANCE_RATE, dto, req, res);
  }

  @Get(T.RECRUITMENT_FUNNEL)
  @ApiOperation({
    summary: 'Recruitment funnel',
    description: `Candidates reaching each step (Sourced, Screening, Interview, Offer, Pre-boarding, Hired) with conversion and drop-off. Filters: Date Range (default last 3 months), Department, Job, Source.${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  recruitmentFunnel(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.RECRUITMENT_FUNNEL, dto, req, res);
  }

  @Get(T.CANDIDATE_PIPELINE_MOVEMENT)
  @ApiOperation({
    summary: 'Candidate pipeline movement',
    description: `Moves into and out of each pipeline stage, and archives from it.${FILTERS_ORG}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  candidatePipelineMovement(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.CANDIDATE_PIPELINE_MOVEMENT, dto, req, res);
  }

  @Get(T.REFERRALS)
  @ApiOperation({
    summary: 'Referrals',
    description: `Employee referrals per referrer: in progress, hired, rejected and hire conversion.${FILTERS_ORG}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  referrals(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.REFERRALS, dto, req, res);
  }

  // --- Recruiter performance --------------------------------------------------------

  @Get(T.POSITIONS_CLOSED)
  @ApiOperation({
    summary: 'Positions closed',
    description: `Hires credited to each recruiter of the job, with average time to hire. Date Range is Hired On.${FILTERS_RECRUITER}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  positionsClosed(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.POSITIONS_CLOSED, dto, req, res);
  }

  @Get(T.RECRUITER_EFFORT)
  @ApiOperation({
    summary: 'Recruiter effort',
    description: `Per user: candidates sourced, stage moves, interviews scheduled and candidates archived.${FILTERS_RECRUITER}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  recruiterEffort(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.RECRUITER_EFFORT, dto, req, res);
  }

  @Get(T.INDIVIDUAL_RECRUITER_REPORT)
  @ApiOperation({
    summary: 'Individual recruiter report',
    description: `The recruiter's jobs with candidates, interviews, offers, hires and open positions. Required: Recruiter.${FILTERS_RECRUITER}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  individualRecruiterReport(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.INDIVIDUAL_RECRUITER_REPORT, dto, req, res);
  }

  @Get(T.TIME_SPENT_AT_EACH_STAGE)
  @ApiOperation({
    summary: 'Time spent at each stage',
    description: `Average, median and longest time in each pipeline stage, for moves in the period.${FILTERS_ORG}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  timeSpentAtEachStage(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.TIME_SPENT_AT_EACH_STAGE, dto, req, res);
  }

  @Get(T.JOBS_WITH_NO_ACTIVITY)
  @ApiOperation({
    summary: 'Jobs with no activity',
    description: `Open jobs with no candidate added, moved, interviewed or archived in the period.${FILTERS_RECRUITER}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  jobsWithNoActivity(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.JOBS_WITH_NO_ACTIVITY, dto, req, res);
  }

  @Get(T.PANEL_MEMBERS_ACTIVITY)
  @ApiOperation({
    summary: "Panel member's activity",
    description: `Interviews per panel member: completed, upcoming, cancelled, feedback submitted / pending and average rating.${FILTERS_ORG}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  panelMembersActivity(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.PANEL_MEMBERS_ACTIVITY, dto, req, res);
  }

  // --- Candidates -------------------------------------------------------------------

  @Get(T.STAGES_WHERE_CANDIDATES_WERE_ARCHIVED)
  @ApiOperation({
    summary: 'Stages where candidates were archived',
    description: `Candidates archived in the period, by the stage they were in.${FILTERS_ORG}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  stagesWhereCandidatesWereArchived(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.STAGES_WHERE_CANDIDATES_WERE_ARCHIVED, dto, req, res);
  }

  @Get(T.CANDIDATES_ARCHIVED_REASONS)
  @ApiOperation({
    summary: 'Candidates archived reasons',
    description: `Candidates archived in the period, by archive reason.${FILTERS_ORG}${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  candidatesArchivedReasons(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.CANDIDATES_ARCHIVED_REASONS, dto, req, res);
  }

  @Get(T.CANDIDATE_SURVEY)
  @ApiOperation({
    summary: 'Candidate survey',
    description: `Per survey: invitations sent, responses and response rate. Filters: Date Range (default last 3 months), search.${RESPONSE}`,
  })
  @ApiOkResponse({ type: HiringInsightResponseDTO })
  candidateSurvey(
    @Query() dto: HiringReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.CANDIDATE_SURVEY, dto, req, res);
  }

  private run(type: T, dto: HiringReportRequestDTO, req: AuthenticatedRequest, res: Response) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
