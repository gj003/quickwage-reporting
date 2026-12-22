/**
 * Hire > Home > Insights. Each insight is a report (statistics table:
 * paginated, downloadable, schedulable) plus a chart and highlights computed
 * over all matching rows. Sources are in hiring-report.sources.ts.
 */
import { NotFoundException } from '@nestjs/common';
import {
  HiringInsightSection as S,
  HiringInsightType as T,
  type HiringFilterKey,
} from './dto/hiring-report.dto';
import type {
  HiringColumn,
  HiringHighlight,
  HiringInsightDefinition,
  HiringSourceContext,
  HiringSummaryRow,
  UnavailableHiringInsight,
} from './dto/hiring-report-definition.dto';
import {
  FUNNEL_STAGES,
  OPEN_JOB,
  archiveEvents,
  candidateBase,
  candidateStatsByJob,
  daysBetween,
  jobBase,
  personName,
  stageKey,
  userJoin,
  userName,
} from './hiring-report.sources';

// --- Columns -------------------------------------------------------------------

const col = (
  key: string,
  label: string,
  kind: HiringColumn['kind'],
  sql: string,
  extra: Partial<HiringColumn> = {},
): HiringColumn => ({ key, label, kind, sql, ...extra });

/** `num` as a percentage of `den` (NULL when `den` is 0). */
const pct = (num: string, den: string) => `ROUND(100.0 * (${num}) / NULLIF(${den}, 0), 2)`;
const count = (where: string) => `COUNT(*) FILTER (WHERE ${where})`;

const HIRED = count('r.hired_at IS NOT NULL');
const REJECTED = count('r.is_rejected');
/** Share of all rows of the (grouped) result. */
const SHARE = `ROUND(100.0 * COUNT(*) / NULLIF(SUM(COUNT(*)) OVER (), 0), 2)`;

const SOURCE = col('source', 'Source', 'text', 'r.source_name');
const SOURCE_CATEGORY = col('source_category', 'Source Category', 'text', 'r.source_category');
const SOURCED = col('sourced', 'Sourced', 'count', 'COUNT(*)');
const HIRED_COL = col('hired', 'Hired', 'count', HIRED);
const JOB_CODE = col('job_code', 'Job ID', 'text', 'r.job_code');
const JOB_TITLE = col('job_title', 'Job Title', 'text', 'r.job_title');
const DEPARTMENT = col('department', 'Department', 'text', 'r.department_name');
const JOB_STATUS = col('status', 'Status', 'text', 'INITCAP(r.job_status)');
const HIRING_MANAGER = col('hiring_manager', 'Hiring Manager', 'text', 'r.hiring_manager', {
  fallback: 'Not assigned',
});
const RECRUITERS = col('recruiters', 'Recruiters', 'text', 'r.recruiters', {
  fallback: 'Not assigned',
});
const POSTED_ON = col('posted_on', 'Posted On', 'date', 'r.posted_at');

const BY_SOURCE = 'r.source_name, r.source_category';
const SOURCE_SEARCH = ['r.source_name', 'r.source_category'];
const JOB_SEARCH = ['r.job_title', 'r.job_code', 'r.department_name'];

// --- Filters -------------------------------------------------------------------

const ORG: HiringFilterKey[] = ['date_range', 'department_ids', 'job_listing_ids'];
const CANDIDATE_FILTERS: HiringFilterKey[] = [...ORG, 'sources', 'search'];

// --- Highlights ----------------------------------------------------------------

const n = (value: unknown) => {
  const number = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
};
const plural = (value: number, one: string, many = `${one}s`) =>
  `${value} ${value === 1 ? one : many}`;
const sum = (rows: HiringSummaryRow[], key: string) => rows.reduce((t, r) => t + n(r[key]), 0);
const ratio = (num: number, den: number) => (den ? Math.round((num * 10000) / den) / 100 : 0);
const days = (value: number) => plural(Math.round(value * 10) / 10, 'day');

/** The row with the highest (or lowest) positive `key`; ties keep summary order. */
function pick(rows: HiringSummaryRow[], key: string, lowest = false) {
  return rows
    .filter((row) => n(row[key]) > 0)
    .reduce<HiringSummaryRow | undefined>(
      (best, row) =>
        !best || (lowest ? n(row[key]) < n(best[key]) : n(row[key]) > n(best[key])) ? row : best,
      undefined,
    );
}

const highlight = (
  key: string,
  label: string,
  value: number | string | null,
  text: string,
): HiringHighlight => ({ key, label, value, text });

/**
 * The row with the highest (or lowest) positive `by` as a highlight, its
 * `name` column naming it; `none` when no row qualifies.
 */
function best(
  rows: HiringSummaryRow[],
  options: {
    key: string;
    label: string;
    by: string;
    name: string;
    text: (value: number, name: string) => string;
    none: string;
    lowest?: boolean;
  },
) {
  const row = pick(rows, options.by, options.lowest);
  return row
    ? highlight(
        options.key,
        options.label,
        n(row[options.by]),
        options.text(n(row[options.by]), String(row[options.name])),
      )
    : highlight(options.key, options.label, null, options.none);
}

// --- Sources -------------------------------------------------------------------

/** Candidates who applied in the period. */
const appliedInPeriod = (ctx: HiringSourceContext) =>
  `SELECT * FROM (${candidateBase(ctx)}) cb WHERE ${ctx.dateMatch('cb.applied_at')}`;

/** Candidates hired in the period, with days to hire. */
const hiredInPeriod = (ctx: HiringSourceContext) =>
  `SELECT cb.*, ${daysBetween('cb.hired_at', 'cb.applied_at')} AS days_to_hire,
  date_trunc('month', cb.hired_at AT TIME ZONE $2::text) AS hired_month
FROM (${candidateBase(ctx)}) cb
WHERE cb.hired_at IS NOT NULL AND ${ctx.dateMatch('cb.hired_at')}`;

const funnelSource = (ctx: HiringSourceContext) =>
  `SELECT cb.*, st.stage_rank, st.stage_name
FROM (${appliedInPeriod(ctx)}) cb
CROSS JOIN (VALUES ${FUNNEL_STAGES.map(([rank, name]) => `(${rank}, '${name}')`).join(', ')}) st(stage_rank, stage_name)`;

const pipelineMovements = (ctx: HiringSourceContext) =>
  `SELECT ev.movement, ev.candidate_id, ev.moved_at, TRIM(s.name) AS stage_name, s.display_order,
  ${stageKey('s')} AS stage_key, j.job_listing_id, j.job_title, COALESCE(d.name, 'No department') AS department_name
FROM (
  SELECT 'IN' AS movement, h.candidate_id, h.to_pipeline_stage_id AS stage_id, h.created_at AS moved_at
  FROM candidate_stage_history h
  WHERE h.company_id = $1::uuid AND h.deleted_at IS NULL AND h.to_pipeline_stage_id IS NOT NULL
  UNION ALL
  SELECT 'OUT', h.candidate_id, h.from_pipeline_stage_id, h.created_at
  FROM candidate_stage_history h
  WHERE h.company_id = $1::uuid AND h.deleted_at IS NULL AND h.from_pipeline_stage_id IS NOT NULL
  UNION ALL
  SELECT 'ARCHIVED', ah.candidate_id, ah.pipeline_stage_id, ah.created_at
  FROM candidate_archive_history ah
  WHERE ah.company_id = $1::uuid AND ah.deleted_at IS NULL AND ah.action = 'ARCHIVED'
    AND ah.pipeline_stage_id IS NOT NULL
) ev
JOIN candidates c ON c.candidate_id = ev.candidate_id AND c.deleted_at IS NULL
JOIN job_pipeline_stages s ON s.job_pipeline_stage_id = ev.stage_id
JOIN job_listings j ON j.job_listing_id = s.job_listing_id AND j.company_id = $1::uuid AND j.deleted_at IS NULL
LEFT JOIN departments d ON d.id = j.department_id
WHERE ${[ctx.dateMatch('ev.moved_at'), ctx.departmentMatch('j.department_id'), ctx.jobMatch('j.job_listing_id')].join('\n  AND ')}`;

const referrals = (ctx: HiringSourceContext) =>
  `SELECT cb.*, ref.emp_id AS referrer_number, ${userName('ref')} AS referrer_name
FROM (${appliedInPeriod(ctx)}) cb
${userJoin('cb.referred_by', 'ref')}
WHERE cb.referred_by IS NOT NULL`;

const hiresByRecruiter = (ctx: HiringSourceContext) =>
  `SELECT cb.*, rec.recruiter_id, rcu.emp_id AS recruiter_number, ${userName('rcu')} AS recruiter_name
FROM (${hiredInPeriod(ctx)}) cb
LEFT JOIN LATERAL unnest(cb.recruiter_ids) AS rec(recruiter_id) ON TRUE
${userJoin('rec.recruiter_id', 'rcu')}
WHERE ${ctx.recruiterMatch('rec.recruiter_id')}`;

const recruiterActivity = (ctx: HiringSourceContext) =>
  `SELECT ev.user_id, ev.activity, ev.at, u.emp_id AS user_number, ${userName('u')} AS user_name
FROM (
  SELECT COALESCE(c.sourced_by, c.created_by) AS user_id, 'SOURCED' AS activity, c.created_at AS at, c.job_listing_id
  FROM candidates c
  WHERE c.company_id = $1::uuid AND c.deleted_at IS NULL AND c.merged_into_candidate_id IS NULL
  UNION ALL
  SELECT h.moved_by, 'MOVED', h.created_at, c.job_listing_id
  FROM candidate_stage_history h JOIN candidates c ON c.candidate_id = h.candidate_id
  WHERE h.company_id = $1::uuid AND h.deleted_at IS NULL
  UNION ALL
  SELECT i.organiser_user_id, 'INTERVIEW', i.created_at, i.job_listing_id
  FROM interviews i JOIN candidates c ON c.candidate_id = i.candidate_id AND c.company_id = $1::uuid
  WHERE i.deleted_at IS NULL
  UNION ALL
  SELECT ah.actor_id, 'ARCHIVED', ah.created_at, COALESCE(ah.job_listing_id, c.job_listing_id)
  FROM candidate_archive_history ah JOIN candidates c ON c.candidate_id = ah.candidate_id
  WHERE ah.company_id = $1::uuid AND ah.deleted_at IS NULL AND ah.action = 'ARCHIVED'
) ev
JOIN job_listings j ON j.job_listing_id = ev.job_listing_id AND j.company_id = $1::uuid AND j.deleted_at IS NULL
JOIN "user" u ON u.user_id = ev.user_id
LEFT JOIN user_info ui ON ui.user_id = u.user_id AND ui.deleted_at IS NULL
WHERE ${[
    'ev.user_id IS NOT NULL',
    ctx.dateMatch('ev.at'),
    ctx.departmentMatch('j.department_id'),
    ctx.jobMatch('j.job_listing_id'),
    ctx.recruiterMatch('ev.user_id'),
  ].join('\n  AND ')}`;

/**
 * Time in a stage: each move out of a stage, from when the candidate
 * entered it (previous move, or when they were added).
 */
const stageDurations = (ctx: HiringSourceContext) =>
  `SELECT m.candidate_id, TRIM(s.name) AS stage_name, s.display_order, m.left_at,
  ${daysBetween('m.left_at', 'm.entered_at')} AS days, j.job_listing_id, j.job_title
FROM (
  SELECT h.candidate_id, h.from_pipeline_stage_id, h.created_at AS left_at,
    COALESCE(LAG(h.created_at) OVER (
      PARTITION BY h.candidate_id ORDER BY h.created_at, h.candidate_stage_history_id
    ), c.created_at) AS entered_at
  FROM candidate_stage_history h
  JOIN candidates c ON c.candidate_id = h.candidate_id AND c.company_id = $1::uuid AND c.deleted_at IS NULL
  WHERE h.company_id = $1::uuid AND h.deleted_at IS NULL
) m
JOIN job_pipeline_stages s ON s.job_pipeline_stage_id = m.from_pipeline_stage_id
JOIN job_listings j ON j.job_listing_id = s.job_listing_id AND j.company_id = $1::uuid AND j.deleted_at IS NULL
WHERE ${[ctx.dateMatch('m.left_at'), ctx.departmentMatch('j.department_id'), ctx.jobMatch('j.job_listing_id')].join('\n  AND ')}`;

const OFFER_RELEASED = `UPPER(o.status) IN ('APPROVED', 'ACCEPTED', 'DECLINED', 'REVOKED')`;
const offers = (ctx: HiringSourceContext) =>
  `SELECT o.preboarding_offer_id, UPPER(o.status) AS offer_status, o.created_at AS offered_at,
  COALESCE(j.job_listing_id::text, p.job_title, '-') AS job_key, j.job_code,
  COALESCE(j.job_title, p.job_title, 'Not linked to a job') AS job_title,
  COALESCE(d.name, 'No department') AS department_name
FROM preboarding_offers o
JOIN preboardings p ON p.preboarding_id = o.preboarding_id AND p.deleted_at IS NULL
LEFT JOIN job_listings j ON j.job_listing_id = p.job_listing_id AND j.deleted_at IS NULL
LEFT JOIN departments d ON d.id = COALESCE(p.department_id, j.department_id)
WHERE ${[
    'o.company_id = $1::uuid',
    'o.deleted_at IS NULL',
    OFFER_RELEASED,
    ctx.dateMatch('o.created_at'),
    ctx.departmentMatch('COALESCE(p.department_id, j.department_id)'),
    ctx.jobMatch('p.job_listing_id'),
  ].join('\n  AND ')}`;

const INTERVIEWERS = `CASE WHEN i.interviewers_json ~ '^\\s*\\[' THEN i.interviewers_json::jsonb ELSE '[]'::jsonb END`;
const panelActivity = (ctx: HiringSourceContext) =>
  `SELECT i.interview_id, LOWER(i.status) AS interview_status, i.start_at,
  COALESCE(iv.user_id, iv.email, LOWER(iv.name)) AS member_key,
  pm.emp_id AS member_number,
  COALESCE(${personName('pmi')}, iv.name, iv.email, pm.email) AS member_name,
  COALESCE(iv.email, pm.email) AS member_email,
  sc.submitted AS feedback_submitted, sc.rating
FROM interviews i
JOIN candidates c ON c.candidate_id = i.candidate_id AND c.company_id = $1::uuid AND c.deleted_at IS NULL
JOIN job_listings j ON j.job_listing_id = i.job_listing_id AND j.company_id = $1::uuid AND j.deleted_at IS NULL
CROSS JOIN LATERAL (
  SELECT LOWER(NULLIF(TRIM(e->>'user_id'), '')) AS user_id, NULLIF(TRIM(e->>'name'), '') AS name,
    LOWER(NULLIF(TRIM(e->>'email'), '')) AS email
  FROM jsonb_array_elements(${INTERVIEWERS}) e
  WHERE jsonb_typeof(e) = 'object'
) iv
LEFT JOIN "user" pm ON pm.user_id::text = iv.user_id
LEFT JOIN user_info pmi ON pmi.user_id = pm.user_id AND pmi.deleted_at IS NULL
LEFT JOIN LATERAL (
  SELECT COUNT(*) > 0 AS submitted, AVG(s.overall_rating) AS rating
  FROM interview_scores s
  WHERE s.interview_id = i.interview_id AND s.deleted_at IS NULL AND s.interviewer_id::text = iv.user_id
) sc ON TRUE
WHERE ${[
    'i.deleted_at IS NULL',
    'COALESCE(iv.user_id, iv.email, iv.name) IS NOT NULL',
    ctx.dateMatch('i.start_at'),
    ctx.departmentMatch('j.department_id'),
    ctx.jobMatch('j.job_listing_id'),
  ].join('\n  AND ')}`;

const openPositions = (ctx: HiringSourceContext) =>
  jobBase(ctx, {
    select: [
      'COALESCE(cs.hired_total, 0) AS hired',
      'COALESCE(cs.active_candidates, 0) AS active_candidates',
      'GREATEST(j.no_of_positions - COALESCE(cs.hired_total, 0), 0) AS open_positions',
    ],
    joins: [candidateStatsByJob(ctx)],
    where: [OPEN_JOB, ctx.recruiterOverlap('j.recruiter_ids')],
  });

const recruiterJobs = (ctx: HiringSourceContext) =>
  jobBase(ctx, {
    select: [
      'COALESCE(cs.candidates, 0) AS candidates',
      'COALESCE(cs.active_candidates, 0) AS active_candidates',
      'COALESCE(cs.interviewed, 0) AS interviewed',
      'COALESCE(cs.offered, 0) AS offered',
      'COALESCE(cs.hired, 0) AS hired',
      'GREATEST(j.no_of_positions - COALESCE(cs.hired_total, 0), 0) AS open_positions',
    ],
    joins: [
      candidateStatsByJob(ctx, [
        `${count(ctx.dateMatch('cb.applied_at'))} AS candidates`,
        `${count(`${ctx.dateMatch('cb.applied_at')} AND cb.max_rank >= 3`)} AS interviewed`,
        `${count(`${ctx.dateMatch('cb.applied_at')} AND cb.max_rank >= 4`)} AS offered`,
        `${count(`cb.hired_at IS NOT NULL AND ${ctx.dateMatch('cb.hired_at')}`)} AS hired`,
      ]),
    ],
    where: [`j.status <> 'DRAFT'`, ctx.recruiterOverlap('j.recruiter_ids')],
  });

const inactiveJobs = (ctx: HiringSourceContext) =>
  jobBase(ctx, {
    select: [
      'act.last_activity_at',
      `${daysBetween('now()', 'COALESCE(act.last_activity_at, j.created_at)')} AS days_inactive`,
      'COALESCE(cs.active_candidates, 0) AS active_candidates',
    ],
    joins: [
      candidateStatsByJob(ctx),
      `LEFT JOIN LATERAL (
  SELECT MAX(a.at) AS last_activity_at, ${count(ctx.dateMatch('a.at'))} AS activity_in_period
  FROM (
    SELECT c.created_at AS at FROM candidates c
    WHERE c.job_listing_id = j.job_listing_id AND c.deleted_at IS NULL
    UNION ALL
    SELECT h.created_at FROM candidate_stage_history h
    JOIN candidates c ON c.candidate_id = h.candidate_id
    WHERE c.job_listing_id = j.job_listing_id AND h.deleted_at IS NULL
    UNION ALL
    SELECT i.created_at FROM interviews i
    WHERE i.job_listing_id = j.job_listing_id AND i.deleted_at IS NULL
    UNION ALL
    SELECT ah.created_at FROM candidate_archive_history ah
    WHERE ah.job_listing_id = j.job_listing_id AND ah.deleted_at IS NULL
  ) a
) act ON TRUE`,
    ],
    where: [
      OPEN_JOB,
      'COALESCE(act.activity_in_period, 0) = 0',
      ctx.filters.to_date
        ? `(j.created_at AT TIME ZONE $2::text)::date <= ${ctx.bind(ctx.filters.to_date)}::date`
        : 'TRUE',
      ctx.recruiterOverlap('j.recruiter_ids'),
    ],
  });

const surveys = (ctx: HiringSourceContext) =>
  `SELECT s.candidate_survey_id, s.name, s.status,
  (SELECT COUNT(*) FROM candidate_survey_invitations inv
    WHERE inv.candidate_survey_id = s.candidate_survey_id AND inv.deleted_at IS NULL
      AND ${ctx.dateMatch('inv.created_at')}) AS invitations,
  (SELECT COUNT(*) FROM candidate_survey_responses rsp
    WHERE rsp.survey_id = s.candidate_survey_id AND rsp.deleted_at IS NULL
      AND ${ctx.dateMatch('rsp.submitted_at')}) AS responses
FROM candidate_surveys s
WHERE s.company_id = $1::uuid AND s.deleted_at IS NULL AND UPPER(s.status) <> 'DELETED'`;

// --- Definitions -----------------------------------------------------------------

const DEFINITIONS: HiringInsightDefinition[] = [
  // ---- Sourcing efficiency -------------------------------------------------------
  {
    type: T.APPLICATIONS_FROM_SOURCES,
    section: S.SOURCING_EFFICIENCY,
    title: 'Applications from sources',
    description:
      'Candidates added from each source in the period, how many were hired, and the hire and rejection rates.',
    filenameBase: 'Applications_from_sources',
    filters: CANDIDATE_FILTERS,
    dateFilterLabel: 'Applied On',
    source: appliedInPeriod,
    table: {
      columns: [
        SOURCE,
        SOURCE_CATEGORY,
        SOURCED,
        HIRED_COL,
        col('hired_conversion_percent', 'Hired Conversion %', 'percent', pct(HIRED, 'COUNT(*)')),
        col('rejection_percent', 'Rejection %', 'percent', pct(REJECTED, 'COUNT(*)')),
      ],
      groupBy: BY_SOURCE,
      orderBy: `COUNT(*) DESC, ${BY_SOURCE}`,
    },
    searchColumns: SOURCE_SEARCH,
    chart: {
      kind: 'donut',
      title: 'Applications from sources',
      category: 'source',
      series: [
        { key: 'sourced', label: 'Sourced' },
        { key: 'hired', label: 'Hired' },
      ],
      format: 'count',
    },
    highlights: (rows) => [
      best(rows, {
        key: 'most_sourced_from',
        label: 'Most sourced from',
        by: 'sourced',
        name: 'source',
        text: (v, name) => `${plural(v, 'candidate')} sourced from ${name}`,
        none: 'No candidates sourced in this period',
      }),
      best(rows, {
        key: 'least_sourced_from',
        label: 'Least sourced from',
        by: 'sourced',
        name: 'source',
        lowest: true,
        text: (v, name) => `${plural(v, 'candidate')} sourced from ${name}`,
        none: 'No candidates sourced in this period',
      }),
      best(rows, {
        key: 'most_hired_from',
        label: 'Most hired from',
        by: 'hired',
        name: 'source',
        text: (v, name) => `${plural(v, 'candidate')} hired from ${name}`,
        none: 'No candidates hired from these sources yet',
      }),
    ],
  },
  {
    type: T.SOURCE_TO_HIRE_CONVERSION,
    section: S.SOURCING_EFFICIENCY,
    title: 'Source to hire conversion',
    description:
      'How far candidates from each source got: screened, interviewed, offered and hired, with the source-to-hire rate.',
    filenameBase: 'Source_to_hire_conversion',
    filters: CANDIDATE_FILTERS,
    dateFilterLabel: 'Applied On',
    source: appliedInPeriod,
    table: {
      columns: [
        SOURCE,
        SOURCE_CATEGORY,
        SOURCED,
        col('screened', 'Screened', 'count', count('r.max_rank >= 2')),
        col('interviewed', 'Interviewed', 'count', count('r.max_rank >= 3')),
        col('offered', 'Offered', 'count', count('r.max_rank >= 4')),
        HIRED_COL,
        col('source_to_hire_percent', 'Source to Hire %', 'percent', pct(HIRED, 'COUNT(*)')),
      ],
      groupBy: BY_SOURCE,
      orderBy: `COUNT(*) DESC, ${BY_SOURCE}`,
    },
    searchColumns: SOURCE_SEARCH,
    chart: {
      kind: 'bar',
      title: 'Source to hire conversion',
      category: 'source',
      series: [{ key: 'source_to_hire_percent', label: 'Source to Hire %' }],
      format: 'percent',
    },
    highlights: (rows) => {
      const sourced = sum(rows, 'sourced');
      const hired = sum(rows, 'hired');
      return [
        best(rows, {
          key: 'best_converting_source',
          label: 'Best converting source',
          by: 'source_to_hire_percent',
          name: 'source',
          text: (v, name) => `${v}% of candidates from ${name} were hired`,
          none: 'No candidates hired in this period',
        }),
        highlight(
          'overall_conversion',
          'Overall source to hire',
          ratio(hired, sourced),
          `${plural(hired, 'hire')} out of ${plural(sourced, 'candidate')} sourced (${ratio(hired, sourced)}%)`,
        ),
      ];
    },
  },
  {
    type: T.DIRECT_REJECTS_FROM_SOURCING_STAGE,
    section: S.SOURCING_EFFICIENCY,
    title: 'Direct rejects from sourcing stage',
    description:
      'Candidates archived without moving past the first (sourced / applied) stage, by source.',
    filenameBase: 'Direct_rejects_from_sourcing_stage',
    filters: CANDIDATE_FILTERS,
    dateFilterLabel: 'Applied On',
    source: appliedInPeriod,
    table: {
      columns: [
        SOURCE,
        SOURCE_CATEGORY,
        SOURCED,
        col(
          'direct_rejects',
          'Direct Rejects',
          'count',
          count('r.is_rejected AND r.max_rank <= 1'),
        ),
        col(
          'direct_reject_percent',
          'Direct Reject %',
          'percent',
          pct(count('r.is_rejected AND r.max_rank <= 1'), 'COUNT(*)'),
        ),
      ],
      groupBy: BY_SOURCE,
      orderBy: `${count('r.is_rejected AND r.max_rank <= 1')} DESC, COUNT(*) DESC, ${BY_SOURCE}`,
    },
    searchColumns: SOURCE_SEARCH,
    chart: {
      kind: 'bar',
      title: 'Direct rejects by source',
      category: 'source',
      series: [{ key: 'direct_rejects', label: 'Direct Rejects' }],
      format: 'count',
    },
    highlights: (rows) => {
      const sourced = sum(rows, 'sourced');
      const rejects = sum(rows, 'direct_rejects');
      return [
        highlight(
          'direct_rejects',
          'Direct rejects',
          rejects,
          `${plural(rejects, 'candidate')} rejected at the sourcing stage (${ratio(rejects, sourced)}% of sourced)`,
        ),
        best(rows, {
          key: 'most_direct_rejects_from',
          label: 'Most direct rejects from',
          by: 'direct_rejects',
          name: 'source',
          text: (v, name) => `${plural(v, 'candidate')} from ${name} rejected directly`,
          none: 'No direct rejects in this period',
        }),
      ];
    },
  },

  // ---- Organization metrics ---------------------------------------------------------
  {
    type: T.TIME_TO_HIRE,
    section: S.ORGANIZATION_METRICS,
    title: 'Time to hire',
    description:
      'Days from a candidate being added to being moved to Hired, per job, for hires in the period.',
    filenameBase: 'Time_to_hire',
    filters: CANDIDATE_FILTERS,
    dateFilterLabel: 'Hired On',
    source: hiredInPeriod,
    table: {
      columns: [
        JOB_CODE,
        JOB_TITLE,
        DEPARTMENT,
        col('hires', 'Hires', 'count', 'COUNT(*)'),
        col('average_days_to_hire', 'Average Time to Hire (Days)', 'days', 'AVG(r.days_to_hire)'),
        col('fastest_hire_days', 'Fastest Hire (Days)', 'days', 'MIN(r.days_to_hire)'),
        col('slowest_hire_days', 'Slowest Hire (Days)', 'days', 'MAX(r.days_to_hire)'),
      ],
      groupBy: 'r.job_listing_id, r.job_code, r.job_title, r.department_name',
      orderBy: 'AVG(r.days_to_hire) DESC, r.job_title, r.job_listing_id',
    },
    searchColumns: JOB_SEARCH,
    summary: {
      columns: [
        col('month', 'Month', 'text', `to_char(r.hired_month, 'Mon YYYY')`),
        col('hires', 'Hires', 'count', 'COUNT(*)'),
        col('average_days_to_hire', 'Average Time to Hire (Days)', 'days', 'AVG(r.days_to_hire)'),
        col('total_days', 'Total Days', 'number', 'SUM(r.days_to_hire)'),
      ],
      groupBy: 'r.hired_month',
      orderBy: 'r.hired_month',
    },
    chart: {
      kind: 'line',
      title: 'Average time to hire by month',
      category: 'month',
      series: [{ key: 'average_days_to_hire', label: 'Average Time to Hire (Days)' }],
      format: 'days',
    },
    highlights: (rows) => {
      const hires = sum(rows, 'hires');
      return [
        highlight(
          'average_time_to_hire',
          'Average time to hire',
          hires ? Math.round((sum(rows, 'total_days') / hires) * 10) / 10 : null,
          hires
            ? `${days(sum(rows, 'total_days') / hires)} on average across ${plural(hires, 'hire')}`
            : 'No hires in this period',
        ),
        best(rows, {
          key: 'fastest_month',
          label: 'Fastest month',
          by: 'average_days_to_hire',
          name: 'month',
          lowest: true,
          text: (v, name) => `${days(v)} on average in ${name}`,
          none: 'No hires in this period',
        }),
      ];
    },
  },
  {
    type: T.OPEN_POSITIONS,
    section: S.ORGANIZATION_METRICS,
    title: 'Open positions',
    description:
      'Published and on-hold jobs with their positions, hires and positions still open (current snapshot).',
    filenameBase: 'Open_positions',
    filters: ['department_ids', 'job_listing_ids', 'recruiter_ids', 'search'],
    dateFilterLabel: null,
    source: openPositions,
    table: {
      columns: [
        JOB_CODE,
        JOB_TITLE,
        DEPARTMENT,
        col('location', 'Location', 'text', 'r.location'),
        JOB_STATUS,
        col('positions', 'Positions', 'count', 'r.no_of_positions'),
        col('hired', 'Hired', 'count', 'r.hired'),
        col('open_positions', 'Open Positions', 'count', 'r.open_positions'),
        col('active_candidates', 'Active Candidates', 'count', 'r.active_candidates'),
        POSTED_ON,
        col('days_open', 'Days Open', 'days', daysBetween('now()', 'r.posted_at')),
        col('target_hire_date', 'Target Hire Date', 'date', 'r.target_hire_date', {
          dateOnly: true,
        }),
        HIRING_MANAGER,
        RECRUITERS,
      ],
      orderBy: 'r.posted_at, r.job_listing_id',
    },
    searchColumns: JOB_SEARCH,
    summary: {
      columns: [
        DEPARTMENT,
        col('jobs', 'Jobs', 'count', 'COUNT(*)'),
        col('positions', 'Positions', 'count', 'SUM(r.no_of_positions)'),
        col('open_positions', 'Open Positions', 'count', 'SUM(r.open_positions)'),
      ],
      groupBy: 'r.department_name',
      orderBy: 'SUM(r.open_positions) DESC, r.department_name',
    },
    chart: {
      kind: 'bar',
      title: 'Open positions by department',
      category: 'department',
      series: [{ key: 'open_positions', label: 'Open Positions' }],
      format: 'count',
    },
    highlights: (rows) => [
      highlight(
        'open_positions',
        'Open positions',
        sum(rows, 'open_positions'),
        `${plural(sum(rows, 'open_positions'), 'position')} open across ${plural(sum(rows, 'jobs'), 'job')}`,
      ),
      best(rows, {
        key: 'most_openings_in',
        label: 'Most openings in',
        by: 'open_positions',
        name: 'department',
        text: (v, name) => `${plural(v, 'open position')} in ${name}`,
        none: 'No open positions',
      }),
    ],
  },
  {
    type: T.HIRED_POSITIONS,
    section: S.ORGANIZATION_METRICS,
    title: 'Hired positions',
    description: 'Candidates moved to Hired in the period, with job, source and time to hire.',
    filenameBase: 'Hired_positions',
    filters: CANDIDATE_FILTERS,
    dateFilterLabel: 'Hired On',
    source: hiredInPeriod,
    table: {
      columns: [
        col('candidate_id', 'Candidate ID', 'text', 'r.candidate_code'),
        col('candidate_name', 'Candidate Name', 'text', 'r.candidate_name'),
        JOB_CODE,
        JOB_TITLE,
        DEPARTMENT,
        SOURCE,
        col('applied_on', 'Applied On', 'date', 'r.applied_at'),
        col('hired_on', 'Hired On', 'date', 'r.hired_at'),
        col('days_to_hire', 'Time to Hire (Days)', 'days', 'r.days_to_hire'),
      ],
      orderBy: 'r.hired_at DESC, r.candidate_id',
    },
    searchColumns: ['r.candidate_name', 'r.candidate_code', ...JOB_SEARCH, 'r.source_name'],
    summary: {
      columns: [
        DEPARTMENT,
        col('hires', 'Hires', 'count', 'COUNT(*)'),
        col('total_days', 'Total Days', 'number', 'SUM(r.days_to_hire)'),
      ],
      groupBy: 'r.department_name',
      orderBy: 'COUNT(*) DESC, r.department_name',
    },
    chart: {
      kind: 'bar',
      title: 'Hires by department',
      category: 'department',
      series: [{ key: 'hires', label: 'Hires' }],
      format: 'count',
    },
    highlights: (rows) => {
      const hires = sum(rows, 'hires');
      return [
        highlight('total_hires', 'Total hires', hires, `${plural(hires, 'candidate')} hired`),
        best(rows, {
          key: 'most_hires_in',
          label: 'Most hires in',
          by: 'hires',
          name: 'department',
          text: (v, name) => `${plural(v, 'hire')} in ${name}`,
          none: 'No hires in this period',
        }),
        highlight(
          'average_time_to_hire',
          'Average time to hire',
          hires ? Math.round((sum(rows, 'total_days') / hires) * 10) / 10 : null,
          hires ? `${days(sum(rows, 'total_days') / hires)} on average` : 'No hires in this period',
        ),
      ];
    },
  },
  {
    type: T.OFFER_ACCEPTANCE_RATE,
    section: S.ORGANIZATION_METRICS,
    title: 'Offer acceptance rate',
    description:
      'Offers released in the period (approved, accepted, declined or revoked) and how many candidates accepted, per job.',
    filenameBase: 'Offer_acceptance_rate',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'search'],
    dateFilterLabel: 'Offered On',
    source: offers,
    table: {
      columns: [
        JOB_CODE,
        JOB_TITLE,
        DEPARTMENT,
        col('offers_released', 'Offers Released', 'count', 'COUNT(*)'),
        col('accepted', 'Accepted', 'count', count(`r.offer_status = 'ACCEPTED'`)),
        col('declined', 'Declined', 'count', count(`r.offer_status = 'DECLINED'`)),
        col('pending', 'Awaiting Response', 'count', count(`r.offer_status = 'APPROVED'`)),
        col('revoked', 'Revoked', 'count', count(`r.offer_status = 'REVOKED'`)),
        col(
          'acceptance_rate',
          'Acceptance Rate %',
          'percent',
          pct(count(`r.offer_status = 'ACCEPTED'`), 'COUNT(*)'),
        ),
      ],
      groupBy: 'r.job_key, r.job_code, r.job_title, r.department_name',
      orderBy: 'COUNT(*) DESC, r.job_title, r.job_key',
    },
    searchColumns: JOB_SEARCH,
    summary: {
      columns: [
        col('offers_released', 'Offers Released', 'count', 'COUNT(*)'),
        col('accepted', 'Accepted', 'count', count(`r.offer_status = 'ACCEPTED'`)),
        col('declined', 'Declined', 'count', count(`r.offer_status = 'DECLINED'`)),
        col('pending', 'Awaiting Response', 'count', count(`r.offer_status = 'APPROVED'`)),
        col('revoked', 'Revoked', 'count', count(`r.offer_status = 'REVOKED'`)),
        col(
          'acceptance_rate',
          'Acceptance Rate %',
          'percent',
          pct(count(`r.offer_status = 'ACCEPTED'`), 'COUNT(*)'),
        ),
      ],
    },
    chart: {
      kind: 'donut',
      title: 'Offer status',
      category: 'status',
      series: [
        { key: 'accepted', label: 'Accepted' },
        { key: 'declined', label: 'Declined' },
        { key: 'pending', label: 'Awaiting Response' },
        { key: 'revoked', label: 'Revoked' },
      ],
      format: 'count',
      pivot: true,
    },
    highlights: ([totals = {}]) => [
      highlight(
        'acceptance_rate',
        'Offer acceptance rate',
        n(totals.acceptance_rate),
        `${n(totals.acceptance_rate)}% of released offers were accepted`,
      ),
      highlight(
        'offers_released',
        'Offers released',
        n(totals.offers_released),
        `${plural(n(totals.offers_released), 'offer')} released, ${n(totals.accepted)} accepted`,
      ),
      highlight(
        'offers_declined',
        'Offers declined',
        n(totals.declined),
        `${plural(n(totals.declined), 'offer')} declined by candidates`,
      ),
    ],
  },
  {
    type: T.RECRUITMENT_FUNNEL,
    section: S.ORGANIZATION_METRICS,
    title: 'Recruitment funnel',
    description:
      'Of the candidates added in the period, how many reached each step: screening, interview, offer, pre-boarding and hired.',
    filenameBase: 'Recruitment_funnel',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'sources'],
    dateFilterLabel: 'Applied On',
    source: funnelSource,
    table: {
      columns: [
        col('stage', 'Stage', 'text', 'r.stage_name'),
        col('candidates', 'Candidates', 'count', count('r.max_rank >= r.stage_rank')),
        col(
          'percent_of_sourced',
          '% of Sourced',
          'percent',
          pct(count('r.max_rank >= r.stage_rank'), 'COUNT(*)'),
        ),
        col(
          'conversion_from_previous_percent',
          'Conversion from Previous Stage %',
          'percent',
          pct(
            count('r.max_rank >= r.stage_rank'),
            `COALESCE(LAG(${count('r.max_rank >= r.stage_rank')}) OVER (ORDER BY r.stage_rank), ${count('r.max_rank >= r.stage_rank')})`,
          ),
        ),
        col(
          'dropped',
          'Dropped Before This Stage',
          'count',
          `COALESCE(LAG(${count('r.max_rank >= r.stage_rank')}) OVER (ORDER BY r.stage_rank) - ${count('r.max_rank >= r.stage_rank')}, 0)`,
        ),
      ],
      groupBy: 'r.stage_rank, r.stage_name',
      orderBy: 'r.stage_rank',
    },
    chart: {
      kind: 'funnel',
      title: 'Recruitment funnel',
      category: 'stage',
      series: [{ key: 'candidates', label: 'Candidates' }],
      format: 'count',
    },
    highlights: (rows) => {
      const first = n(rows[0]?.candidates);
      const hired = n(rows[rows.length - 1]?.candidates);
      return [
        highlight(
          'overall_conversion',
          'Overall conversion',
          ratio(hired, first),
          `${plural(hired, 'hire')} from ${plural(first, 'candidate')} (${ratio(hired, first)}%)`,
        ),
        best(rows, {
          key: 'biggest_drop_off',
          label: 'Biggest drop-off',
          by: 'dropped',
          name: 'stage',
          text: (v, name) => `${plural(v, 'candidate')} did not reach ${name}`,
          none: 'No drop-off in this period',
        }),
      ];
    },
  },
  {
    type: T.CANDIDATE_PIPELINE_MOVEMENT,
    section: S.ORGANIZATION_METRICS,
    title: 'Candidate pipeline movement',
    description:
      'Candidates moved into and out of each pipeline stage, and archived from it, in the period.',
    filenameBase: 'Candidate_pipeline_movement',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'search'],
    dateFilterLabel: 'Moved On',
    source: pipelineMovements,
    table: {
      columns: [
        col('stage', 'Stage', 'text', 'r.stage_name'),
        col('moved_in', 'Moved In', 'count', count(`r.movement = 'IN'`)),
        col('moved_out', 'Moved Out', 'count', count(`r.movement = 'OUT'`)),
        col('archived', 'Archived', 'count', count(`r.movement = 'ARCHIVED'`)),
        col('candidates', 'Candidates', 'count', 'COUNT(DISTINCT r.candidate_id)'),
      ],
      groupBy: 'r.stage_name',
      orderBy: 'MIN(r.display_order), r.stage_name',
    },
    searchColumns: ['r.stage_name', 'r.job_title'],
    chart: {
      kind: 'bar',
      title: 'Pipeline movement by stage',
      category: 'stage',
      series: [
        { key: 'moved_in', label: 'Moved In' },
        { key: 'moved_out', label: 'Moved Out' },
        { key: 'archived', label: 'Archived' },
      ],
      format: 'count',
    },
    highlights: (rows) => [
      highlight(
        'total_moves',
        'Stage moves',
        sum(rows, 'moved_in'),
        `${plural(sum(rows, 'moved_in'), 'stage move')} in this period`,
      ),
      best(rows, {
        key: 'busiest_stage',
        label: 'Busiest stage',
        by: 'moved_in',
        name: 'stage',
        text: (v, name) => `${plural(v, 'candidate')} moved into ${name}`,
        none: 'No stage moves in this period',
      }),
      best(rows, {
        key: 'most_archived_from',
        label: 'Most archived from',
        by: 'archived',
        name: 'stage',
        text: (v, name) => `${plural(v, 'candidate')} archived from ${name}`,
        none: 'No candidates archived in this period',
      }),
    ],
  },
  {
    type: T.REFERRALS,
    section: S.ORGANIZATION_METRICS,
    title: 'Referrals',
    description:
      'Candidates referred by employees in the period and how many were hired, per referrer.',
    filenameBase: 'Referrals',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'search'],
    dateFilterLabel: 'Applied On',
    source: referrals,
    table: {
      columns: [
        col('employee_number', 'Employee Number', 'text', 'r.referrer_number'),
        col('referred_by', 'Referred By', 'text', 'r.referrer_name', {
          fallback: 'Unknown employee',
        }),
        col('referrals', 'Referrals', 'count', 'COUNT(*)'),
        col(
          'in_progress',
          'In Progress',
          'count',
          count('r.hired_at IS NULL AND NOT r.is_rejected'),
        ),
        HIRED_COL,
        col('rejected', 'Rejected', 'count', count('r.hired_at IS NULL AND r.is_rejected')),
        col('hire_conversion_percent', 'Hire Conversion %', 'percent', pct(HIRED, 'COUNT(*)')),
      ],
      groupBy: 'r.referred_by, r.referrer_number, r.referrer_name',
      orderBy: 'COUNT(*) DESC, r.referrer_name, r.referred_by',
    },
    searchColumns: ['r.referrer_name', 'r.referrer_number'],
    chart: {
      kind: 'bar',
      title: 'Top referrers',
      category: 'referred_by',
      series: [
        { key: 'referrals', label: 'Referrals' },
        { key: 'hired', label: 'Hired' },
      ],
      format: 'count',
      limit: 10,
    },
    highlights: (rows) => [
      highlight(
        'total_referrals',
        'Referrals',
        sum(rows, 'referrals'),
        `${plural(sum(rows, 'referrals'), 'candidate')} referred, ${sum(rows, 'hired')} hired`,
      ),
      best(rows, {
        key: 'top_referrer',
        label: 'Top referrer',
        by: 'referrals',
        name: 'referred_by',
        text: (v, name) => `${name} referred ${plural(v, 'candidate')}`,
        none: 'No referrals in this period',
      }),
    ],
  },

  // ---- Recruiter performance --------------------------------------------------------
  {
    type: T.POSITIONS_CLOSED,
    section: S.RECRUITER_PERFORMANCE,
    title: 'Positions closed',
    description:
      "Hires in the period credited to each recruiter of the hire's job, with the average time to hire.",
    filenameBase: 'Positions_closed',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'recruiter_ids', 'search'],
    dateFilterLabel: 'Hired On',
    source: hiresByRecruiter,
    table: {
      columns: [
        col('employee_number', 'Employee Number', 'text', 'r.recruiter_number'),
        col('recruiter', 'Recruiter', 'text', 'r.recruiter_name', { fallback: 'Not assigned' }),
        col('jobs', 'Jobs', 'count', 'COUNT(DISTINCT r.job_listing_id)'),
        col('positions_closed', 'Positions Closed', 'count', 'COUNT(*)'),
        col('average_days_to_hire', 'Average Time to Hire (Days)', 'days', 'AVG(r.days_to_hire)'),
      ],
      groupBy: 'r.recruiter_id, r.recruiter_number, r.recruiter_name',
      orderBy: 'COUNT(*) DESC, r.recruiter_name NULLS LAST, r.recruiter_id',
    },
    searchColumns: ['r.recruiter_name', 'r.recruiter_number'],
    chart: {
      kind: 'bar',
      title: 'Positions closed by recruiter',
      category: 'recruiter',
      series: [{ key: 'positions_closed', label: 'Positions Closed' }],
      format: 'count',
      limit: 10,
    },
    highlights: (rows) => {
      const credited = rows.filter(
        (row) => row.employee_number || row.recruiter !== 'Not assigned',
      );
      return [
        best(credited, {
          key: 'top_recruiter',
          label: 'Top recruiter',
          by: 'positions_closed',
          name: 'recruiter',
          text: (v, name) => `${name} closed ${plural(v, 'position')}`,
          none: 'No positions closed in this period',
        }),
        best(credited, {
          key: 'fastest_recruiter',
          label: 'Fastest time to hire',
          by: 'average_days_to_hire',
          name: 'recruiter',
          lowest: true,
          text: (v, name) => `${name}: ${days(v)} on average`,
          none: 'No positions closed in this period',
        }),
      ];
    },
  },
  {
    type: T.RECRUITER_EFFORT,
    section: S.RECRUITER_PERFORMANCE,
    title: 'Recruiter effort',
    description:
      'What each user did in Hire in the period: candidates sourced, stage moves, interviews scheduled and candidates archived.',
    filenameBase: 'Recruiter_effort',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'recruiter_ids', 'search'],
    dateFilterLabel: 'Activity On',
    source: recruiterActivity,
    table: {
      columns: [
        col('employee_number', 'Employee Number', 'text', 'r.user_number'),
        col('recruiter', 'Recruiter', 'text', 'r.user_name'),
        col('candidates_sourced', 'Candidates Sourced', 'count', count(`r.activity = 'SOURCED'`)),
        col('stage_moves', 'Stage Moves', 'count', count(`r.activity = 'MOVED'`)),
        col(
          'interviews_scheduled',
          'Interviews Scheduled',
          'count',
          count(`r.activity = 'INTERVIEW'`),
        ),
        col(
          'candidates_archived',
          'Candidates Archived',
          'count',
          count(`r.activity = 'ARCHIVED'`),
        ),
        col('total_actions', 'Total Actions', 'count', 'COUNT(*)'),
      ],
      groupBy: 'r.user_id, r.user_number, r.user_name',
      orderBy: 'COUNT(*) DESC, r.user_name, r.user_id',
    },
    searchColumns: ['r.user_name', 'r.user_number'],
    chart: {
      kind: 'stacked_bar',
      title: 'Recruiter effort',
      category: 'recruiter',
      series: [
        { key: 'candidates_sourced', label: 'Candidates Sourced' },
        { key: 'stage_moves', label: 'Stage Moves' },
        { key: 'interviews_scheduled', label: 'Interviews Scheduled' },
        { key: 'candidates_archived', label: 'Candidates Archived' },
      ],
      format: 'count',
      limit: 10,
    },
    highlights: (rows) => [
      best(rows, {
        key: 'most_active_recruiter',
        label: 'Most active recruiter',
        by: 'total_actions',
        name: 'recruiter',
        text: (v, name) => `${name} with ${plural(v, 'action')}`,
        none: 'No recruiter activity in this period',
      }),
      highlight(
        'total_actions',
        'Total actions',
        sum(rows, 'total_actions'),
        `${plural(sum(rows, 'total_actions'), 'action')} by ${plural(rows.length, 'user')}`,
      ),
    ],
  },
  {
    type: T.INDIVIDUAL_RECRUITER_REPORT,
    section: S.RECRUITER_PERFORMANCE,
    title: 'Individual recruiter report',
    description:
      "The selected recruiter's jobs: candidates added in the period, how far they got, hires and positions still open.",
    filenameBase: 'Individual_recruiter_report',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'recruiter_ids', 'search'],
    requiredFilters: ['recruiter_ids'],
    dateFilterLabel: 'Applied On',
    source: recruiterJobs,
    table: {
      columns: [
        JOB_CODE,
        JOB_TITLE,
        DEPARTMENT,
        JOB_STATUS,
        col('positions', 'Positions', 'count', 'r.no_of_positions'),
        col('candidates', 'Candidates', 'count', 'r.candidates'),
        col('active_candidates', 'Active Candidates', 'count', 'r.active_candidates'),
        col('interviewed', 'Interviewed', 'count', 'r.interviewed'),
        col('offered', 'Offered', 'count', 'r.offered'),
        col('hired', 'Hired', 'count', 'r.hired'),
        col('open_positions', 'Open Positions', 'count', 'r.open_positions'),
      ],
      orderBy: 'r.posted_at DESC, r.job_listing_id',
    },
    searchColumns: JOB_SEARCH,
    summary: {
      columns: [
        col('jobs', 'Jobs', 'count', 'COUNT(*)'),
        col('candidates', 'Candidates', 'count', 'SUM(r.candidates)'),
        col('interviewed', 'Interviewed', 'count', 'SUM(r.interviewed)'),
        col('offered', 'Offered', 'count', 'SUM(r.offered)'),
        col('hired', 'Hired', 'count', 'SUM(r.hired)'),
        col('open_positions', 'Open Positions', 'count', 'SUM(r.open_positions)'),
      ],
    },
    chart: {
      kind: 'bar',
      title: 'Recruiter pipeline',
      category: 'stage',
      series: [
        { key: 'candidates', label: 'Candidates' },
        { key: 'interviewed', label: 'Interviewed' },
        { key: 'offered', label: 'Offered' },
        { key: 'hired', label: 'Hired' },
      ],
      format: 'count',
      pivot: true,
    },
    highlights: ([totals = {}]) => [
      highlight('jobs', 'Jobs', n(totals.jobs), `${plural(n(totals.jobs), 'job')} assigned`),
      highlight(
        'candidates',
        'Candidates',
        n(totals.candidates),
        `${plural(n(totals.candidates), 'candidate')} added, ${n(totals.hired)} hired`,
      ),
      highlight(
        'open_positions',
        'Open positions',
        n(totals.open_positions),
        `${plural(n(totals.open_positions), 'position')} still open`,
      ),
    ],
  },
  {
    type: T.TIME_SPENT_AT_EACH_STAGE,
    section: S.RECRUITER_PERFORMANCE,
    title: 'Time spent at each stage',
    description:
      'How long candidates stayed in each pipeline stage before being moved on, for moves in the period.',
    filenameBase: 'Time_spent_at_each_stage',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'search'],
    dateFilterLabel: 'Moved On',
    source: stageDurations,
    table: {
      columns: [
        col('stage', 'Stage', 'text', 'r.stage_name'),
        col('candidates', 'Candidates', 'count', 'COUNT(DISTINCT r.candidate_id)'),
        col('average_days', 'Average Time (Days)', 'days', 'AVG(r.days)'),
        col(
          'median_days',
          'Median Time (Days)',
          'days',
          'percentile_cont(0.5) WITHIN GROUP (ORDER BY r.days)',
        ),
        col('longest_days', 'Longest Time (Days)', 'days', 'MAX(r.days)'),
      ],
      groupBy: 'r.stage_name',
      orderBy: 'MIN(r.display_order), r.stage_name',
    },
    searchColumns: ['r.stage_name', 'r.job_title'],
    chart: {
      kind: 'bar',
      title: 'Average time spent at each stage',
      category: 'stage',
      series: [{ key: 'average_days', label: 'Average Time (Days)' }],
      format: 'days',
    },
    highlights: (rows) => [
      best(rows, {
        key: 'slowest_stage',
        label: 'Slowest stage',
        by: 'average_days',
        name: 'stage',
        text: (v, name) => `Candidates spend ${days(v)} in ${name} on average`,
        none: 'No stage moves in this period',
      }),
      best(rows, {
        key: 'fastest_stage',
        label: 'Fastest stage',
        by: 'average_days',
        name: 'stage',
        lowest: true,
        text: (v, name) => `Candidates spend ${days(v)} in ${name} on average`,
        none: 'No stage moves in this period',
      }),
    ],
  },
  {
    type: T.JOBS_WITH_NO_ACTIVITY,
    section: S.RECRUITER_PERFORMANCE,
    title: 'Jobs with no activity',
    description:
      'Published or on-hold jobs with no candidate added, moved, interviewed or archived in the period.',
    filenameBase: 'Jobs_with_no_activity',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'recruiter_ids', 'search'],
    dateFilterLabel: 'No Activity Between',
    source: inactiveJobs,
    table: {
      columns: [
        JOB_CODE,
        JOB_TITLE,
        DEPARTMENT,
        JOB_STATUS,
        POSTED_ON,
        col('last_activity_on', 'Last Activity On', 'date', 'r.last_activity_at'),
        col('days_without_activity', 'Days Without Activity', 'days', 'r.days_inactive'),
        col('active_candidates', 'Active Candidates', 'count', 'r.active_candidates'),
        HIRING_MANAGER,
        RECRUITERS,
      ],
      orderBy: 'r.days_inactive DESC, r.job_listing_id',
    },
    searchColumns: JOB_SEARCH,
    summary: {
      columns: [DEPARTMENT, col('jobs', 'Jobs', 'count', 'COUNT(*)')],
      groupBy: 'r.department_name',
      orderBy: 'COUNT(*) DESC, r.department_name',
    },
    chart: {
      kind: 'bar',
      title: 'Jobs with no activity by department',
      category: 'department',
      series: [{ key: 'jobs', label: 'Jobs' }],
      format: 'count',
    },
    highlights: (rows) => [
      highlight(
        'inactive_jobs',
        'Jobs with no activity',
        sum(rows, 'jobs'),
        `${plural(sum(rows, 'jobs'), 'open job')} had no activity in this period`,
      ),
      best(rows, {
        key: 'most_inactive_department',
        label: 'Most inactive jobs in',
        by: 'jobs',
        name: 'department',
        text: (v, name) => `${plural(v, 'job')} in ${name}`,
        none: 'Every open job had activity in this period',
      }),
    ],
  },
  {
    type: T.PANEL_MEMBERS_ACTIVITY,
    section: S.RECRUITER_PERFORMANCE,
    title: "Panel member's activity",
    description:
      'Interviews each panel member was part of in the period, how many were completed and whether feedback was submitted.',
    filenameBase: 'Panel_members_activity',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'search'],
    dateFilterLabel: 'Interview On',
    source: panelActivity,
    table: {
      columns: [
        col('employee_number', 'Employee Number', 'text', 'MAX(r.member_number)'),
        col('panel_member', 'Panel Member', 'text', 'MAX(r.member_name)'),
        col('email', 'Email', 'text', 'MAX(r.member_email)'),
        col('interviews', 'Interviews', 'count', 'COUNT(*)'),
        col('completed', 'Completed', 'count', count(`r.interview_status = 'completed'`)),
        col('upcoming', 'Upcoming', 'count', count(`r.interview_status IN ('scheduled', 'live')`)),
        col(
          'cancelled',
          'Cancelled / No Show',
          'count',
          count(`r.interview_status IN ('cancelled', 'no_show')`),
        ),
        col('feedback_submitted', 'Feedback Submitted', 'count', count('r.feedback_submitted')),
        col(
          'feedback_pending',
          'Feedback Pending',
          'count',
          count(`r.interview_status = 'completed' AND NOT COALESCE(r.feedback_submitted, FALSE)`),
        ),
        col('average_rating', 'Average Rating', 'number', 'ROUND(AVG(r.rating), 2)'),
      ],
      groupBy: 'r.member_key',
      orderBy: 'COUNT(*) DESC, MAX(r.member_name), r.member_key',
    },
    searchColumns: ['r.member_name', 'r.member_email', 'r.member_number'],
    chart: {
      kind: 'bar',
      title: 'Interviews by panel member',
      category: 'panel_member',
      series: [
        { key: 'interviews', label: 'Interviews' },
        { key: 'feedback_submitted', label: 'Feedback Submitted' },
      ],
      format: 'count',
      limit: 10,
    },
    highlights: (rows) => [
      best(rows, {
        key: 'most_interviews',
        label: 'Most interviews',
        by: 'interviews',
        name: 'panel_member',
        text: (v, name) => `${name} took ${plural(v, 'interview')}`,
        none: 'No interviews in this period',
      }),
      highlight(
        'feedback_pending',
        'Feedback pending',
        sum(rows, 'feedback_pending'),
        `${plural(sum(rows, 'feedback_pending'), 'completed interview')} without feedback`,
      ),
    ],
  },

  // ---- Candidates --------------------------------------------------------------------
  {
    type: T.STAGES_WHERE_CANDIDATES_WERE_ARCHIVED,
    section: S.CANDIDATES,
    title: 'Stages where candidates were archived',
    description: 'The pipeline stage candidates were in when they were archived in the period.',
    filenameBase: 'Stages_where_candidates_were_archived',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'search'],
    dateFilterLabel: 'Archived On',
    source: archiveEvents,
    table: {
      columns: [
        col('stage', 'Stage', 'text', 'r.stage_name'),
        col('candidates_archived', 'Candidates Archived', 'count', 'COUNT(*)'),
        col('percent_of_archived', '% of Archived', 'percent', SHARE),
      ],
      groupBy: 'r.stage_name',
      orderBy: 'MIN(r.display_order), r.stage_name',
    },
    searchColumns: ['r.stage_name', 'r.job_title'],
    chart: {
      kind: 'donut',
      title: 'Stages where candidates were archived',
      category: 'stage',
      series: [{ key: 'candidates_archived', label: 'Candidates Archived' }],
      format: 'count',
    },
    highlights: (rows) => [
      best(rows, {
        key: 'most_archived_at',
        label: 'Most archived at',
        by: 'candidates_archived',
        name: 'stage',
        text: (v, name) => `${plural(v, 'candidate')} archived at ${name}`,
        none: 'No candidates archived in this period',
      }),
      highlight(
        'total_archived',
        'Candidates archived',
        sum(rows, 'candidates_archived'),
        `${plural(sum(rows, 'candidates_archived'), 'candidate')} archived`,
      ),
    ],
  },
  {
    type: T.CANDIDATES_ARCHIVED_REASONS,
    section: S.CANDIDATES,
    title: 'Candidates archived reasons',
    description: 'Why candidates were archived in the period.',
    filenameBase: 'Candidates_archived_reasons',
    filters: ['date_range', 'department_ids', 'job_listing_ids', 'search'],
    dateFilterLabel: 'Archived On',
    source: archiveEvents,
    table: {
      columns: [
        col('reason', 'Archive Reason', 'text', 'r.reason'),
        col('candidates_archived', 'Candidates Archived', 'count', 'COUNT(*)'),
        col('percent_of_archived', '% of Archived', 'percent', SHARE),
      ],
      groupBy: 'r.reason',
      orderBy: 'COUNT(*) DESC, r.reason',
    },
    searchColumns: ['r.reason', 'r.job_title'],
    chart: {
      kind: 'donut',
      title: 'Archive reasons',
      category: 'reason',
      series: [{ key: 'candidates_archived', label: 'Candidates Archived' }],
      format: 'count',
    },
    highlights: (rows) => [
      best(rows, {
        key: 'top_reason',
        label: 'Top reason',
        by: 'candidates_archived',
        name: 'reason',
        text: (v, name) => `${plural(v, 'candidate')} archived for "${name}"`,
        none: 'No candidates archived in this period',
      }),
      highlight(
        'total_archived',
        'Candidates archived',
        sum(rows, 'candidates_archived'),
        `${plural(sum(rows, 'candidates_archived'), 'candidate')} archived`,
      ),
    ],
  },
  {
    type: T.CANDIDATE_SURVEY,
    section: S.CANDIDATES,
    title: 'Candidate survey',
    description:
      'Candidate feedback surveys: invitations sent and responses received in the period.',
    filenameBase: 'Candidate_survey',
    filters: ['date_range', 'search'],
    dateFilterLabel: 'Sent / Submitted On',
    source: surveys,
    table: {
      columns: [
        col('survey', 'Survey', 'text', 'r.name'),
        col('status', 'Status', 'text', 'INITCAP(r.status)'),
        col('invitations_sent', 'Invitations Sent', 'count', 'r.invitations'),
        col('responses', 'Responses', 'count', 'r.responses'),
        col('response_rate', 'Response Rate %', 'percent', pct('r.responses', 'r.invitations')),
      ],
      orderBy: 'r.name, r.candidate_survey_id',
    },
    searchColumns: ['r.name'],
    chart: {
      kind: 'bar',
      title: 'Survey responses',
      category: 'survey',
      series: [
        { key: 'invitations_sent', label: 'Invitations Sent' },
        { key: 'responses', label: 'Responses' },
      ],
      format: 'count',
    },
    highlights: (rows) => {
      const sent = sum(rows, 'invitations_sent');
      const responses = sum(rows, 'responses');
      return [
        highlight(
          'responses',
          'Responses',
          responses,
          `${plural(responses, 'response')} to ${plural(sent, 'invitation')}`,
        ),
        highlight(
          'response_rate',
          'Response rate',
          ratio(responses, sent),
          `${ratio(responses, sent)}% of invited candidates responded`,
        ),
      ];
    },
  },
];

const UNAVAILABLE: UnavailableHiringInsight[] = [
  {
    type: T.CAREER_SITES_TRAFFIC,
    section: S.SOURCING_EFFICIENCY,
    title: 'Career sites traffic',
    description: 'Visits to the career site and job pages, and how many visitors applied.',
    reason: 'HRMS does not record career site visits yet.',
  },
];

/** Navigation order. */
const ORDER = Object.values(T);
const byOrder = <D extends { type: T }>(a: D, b: D) =>
  ORDER.indexOf(a.type) - ORDER.indexOf(b.type);

export const HIRING_INSIGHT_DEFINITIONS: ReadonlyMap<T, HiringInsightDefinition> = new Map(
  [...DEFINITIONS].sort(byOrder).map((definition) => [definition.type, definition]),
);

export const UNAVAILABLE_HIRING_INSIGHTS: ReadonlyMap<T, UnavailableHiringInsight> = new Map(
  UNAVAILABLE.map((insight) => [insight.type, insight]),
);

export function getHiringInsightDefinition(type: T): HiringInsightDefinition {
  const definition = HIRING_INSIGHT_DEFINITIONS.get(type);
  if (!definition) throw new NotFoundException(`Unknown hiring insight "${type}".`);
  return definition;
}
