/**
 * SQL building blocks over the HRMS hiring tables. `$1` is the company id
 * and `$2` the report time zone; every filter value is bound through the
 * source context.
 *
 * How HRMS keeps hiring data (see hrms-nestjs recruitment-and-onboarding):
 * - A candidate applies to one job (`candidates.job_listing_id`). Where they
 *   are is `pipeline_stage_id` (a row of the job's `job_pipeline_stages`);
 *   `candidates.stage` is only the stage they were created with. Moves are
 *   logged in `candidate_stage_history`.
 * - Pipeline stages carry `stage_key` (SOURCED, SCREENING, INTERVIEW,
 *   PRE_BOARDING, HIRED) when built from a hiring flow; the default pipeline
 *   only keys Pre-boarding and Hired, so other stages are bucketed by name.
 * - Archiving sets `status = 'ARCHIVED'`, clears `pipeline_stage_id` and logs
 *   the stage and reason in `candidate_archive_history`.
 * - `candidates.source` is free text: a source name ("Naukri Job Posts",
 *   "Employee referral") or a code ("CAREER_PORTAL"). It is matched to the
 *   company's `recruitment_sources` by name or code for the category.
 */
import type { HiringSourceContext } from './dto/hiring-report-definition.dto';

export const personName = (alias: string) =>
  `NULLIF(TRIM(CONCAT_WS(' ', ${alias}.first_name, ${alias}.last_name)), '')`;

/** Joins user `alias` (emp_id, email) and `${alias}i` (user_info names) for a user id. */
export const userJoin = (
  idExpr: string,
  alias: string,
) => `LEFT JOIN "user" ${alias} ON ${alias}.user_id = ${idExpr}
LEFT JOIN user_info ${alias}i ON ${alias}i.user_id = ${alias}.user_id AND ${alias}i.deleted_at IS NULL`;

/** Display name of a joined user (see userJoin), falling back to the email. */
export const userName = (alias: string) => `COALESCE(${personName(`${alias}i`)}, ${alias}.email)`;

/** Stage bucket of a pipeline stage row (alias): its key, else guessed from its name. */
export const stageKey = (p: string) => `COALESCE(NULLIF(UPPER(TRIM(${p}.stage_key)), ''), CASE
    WHEN ${p}.name ~* '(hired|joined)' THEN 'HIRED'
    WHEN ${p}.name ~* 'pre.?boarding' THEN 'PRE_BOARDING'
    WHEN ${p}.name ~* 'offer' THEN 'OFFER'
    WHEN ${p}.name ~* '(interview|assessment|round|panel)' THEN 'INTERVIEW'
    WHEN ${p}.name ~* 'screen' THEN 'SCREENING'
    ELSE 'SOURCED' END)`;

/** Funnel position of a stage bucket. */
export const stageRank = (key: string) => `(CASE ${key}
    WHEN 'SCREENING' THEN 2 WHEN 'INTERVIEW' THEN 3 WHEN 'ASSESSMENT' THEN 3
    WHEN 'OFFER' THEN 4 WHEN 'PRE_BOARDING' THEN 5 WHEN 'HIRED' THEN 6 ELSE 1 END)`;

/** Recruitment funnel steps (rank, label). */
export const FUNNEL_STAGES = [
  [1, 'Sourced'],
  [2, 'Screening'],
  [3, 'Interview'],
  [4, 'Offer'],
  [5, 'Pre-boarding'],
  [6, 'Hired'],
] as const;

/** Days between two timestamps. */
export const daysBetween = (to: string, from: string) =>
  `(EXTRACT(EPOCH FROM (${to}) - (${from})) / 86400.0)`;

const RAW_SOURCE = `NULLIF(TRIM(c.source), '')`;
/** "CAREER_PORTAL" -> "Career Portal"; names are kept as typed. */
const SOURCE_LABEL = `CASE WHEN ${RAW_SOURCE} ~ '^[A-Z0-9_]+$' THEN INITCAP(REPLACE(${RAW_SOURCE}, '_', ' ')) ELSE ${RAW_SOURCE} END`;

/**
 * One row per candidate (not deleted or merged) of the company's jobs:
 * - current_stage_key: bucket of the current (or, archived, last) stage
 * - max_rank: furthest funnel step reached (current stage or any move)
 * - hired_at: first move into a Hired stage (created there: created_at)
 * - is_rejected: archived (or legacy stage REJECTED)
 * - source_name / source_category
 * Department and job filters always apply; the source filter unless `sources: false`.
 */
export function candidateBase(ctx: HiringSourceContext, { sources = true } = {}): string {
  const where = [
    'c.company_id = $1::uuid',
    'c.deleted_at IS NULL',
    'c.merged_into_candidate_id IS NULL',
    ctx.departmentMatch('j.department_id'),
    ctx.jobMatch('c.job_listing_id'),
  ];
  if (sources) where.push(ctx.sourceMatch('so.source_name'));
  return `SELECT c.candidate_id, c.candidate_code,
  COALESCE(${personName('c')}, c.email) AS candidate_name,
  c.created_at AS applied_at, c.status AS candidate_status,
  c.referred_by, c.sourced_by, c.created_by,
  j.job_listing_id, j.job_code, j.job_title, j.status AS job_status, j.department_id,
  COALESCE(d.name, 'No department') AS department_name, j.recruiter_ids,
  so.source_name, so.source_category,
  cur.stage_key AS current_stage_key,
  GREATEST(cur.stage_rank, COALESCE(hist.max_rank, 1)) AS max_rank,
  CASE WHEN hist.hired_at IS NOT NULL THEN hist.hired_at
       WHEN cur.stage_key = 'HIRED' THEN c.created_at END AS hired_at,
  (c.status = 'ARCHIVED' OR UPPER(COALESCE(c.stage, '')) = 'REJECTED') AS is_rejected
FROM candidates c
JOIN job_listings j ON j.job_listing_id = c.job_listing_id
  AND j.company_id = $1::uuid AND j.deleted_at IS NULL
LEFT JOIN departments d ON d.id = j.department_id
LEFT JOIN LATERAL (
  SELECT ah.pipeline_stage_id, ah.stage FROM candidate_archive_history ah
  WHERE ah.candidate_id = c.candidate_id AND ah.company_id = $1::uuid
    AND ah.deleted_at IS NULL AND ah.action = 'ARCHIVED'
  ORDER BY ah.created_at DESC LIMIT 1
) arch ON c.status = 'ARCHIVED'
LEFT JOIN job_pipeline_stages ps
  ON ps.job_pipeline_stage_id = COALESCE(c.pipeline_stage_id, arch.pipeline_stage_id)
CROSS JOIN LATERAL (
  SELECT k.stage_key, ${stageRank('k.stage_key')} AS stage_rank
  FROM (SELECT CASE WHEN ps.job_pipeline_stage_id IS NOT NULL THEN ${stageKey('ps')}
    ELSE UPPER(COALESCE(NULLIF(TRIM(arch.stage), ''), NULLIF(TRIM(c.stage), ''), 'SOURCED')) END AS stage_key) k
) cur
LEFT JOIN LATERAL (
  SELECT MAX(${stageRank(stageKey('hs'))}) AS max_rank,
    MIN(h.created_at) FILTER (WHERE ${stageKey('hs')} = 'HIRED') AS hired_at
  FROM candidate_stage_history h
  JOIN job_pipeline_stages hs ON hs.job_pipeline_stage_id = h.to_pipeline_stage_id
  WHERE h.candidate_id = c.candidate_id AND h.company_id = $1::uuid AND h.deleted_at IS NULL
) hist ON TRUE
CROSS JOIN LATERAL (
  SELECT COALESCE(rs.name, ${SOURCE_LABEL},
      CASE WHEN c.referred_by IS NOT NULL THEN 'Employee referral' END, 'Not specified') AS source_name,
    COALESCE(rsc.name, CASE
      WHEN c.referred_by IS NOT NULL THEN 'Referrals'
      WHEN UPPER(${RAW_SOURCE}) IN ('CAREER_PORTAL', 'CAREER_SITE', 'CAREERS') THEN 'Career Site'
      ELSE 'Other' END) AS source_category
  FROM (SELECT 1) one
  LEFT JOIN LATERAL (
    SELECT rs.name, rs.recruitment_source_category_id FROM recruitment_sources rs
    WHERE rs.company_id = $1::uuid AND rs.deleted_at IS NULL
      AND (LOWER(rs.name) = LOWER(${RAW_SOURCE}) OR LOWER(rs.source_code) = LOWER(${RAW_SOURCE}))
    ORDER BY rs.is_active DESC, rs.display_order, rs.name LIMIT 1
  ) rs ON TRUE
  LEFT JOIN recruitment_source_categories rsc
    ON rsc.recruitment_source_category_id = rs.recruitment_source_category_id AND rsc.deleted_at IS NULL
) so
WHERE ${where.join('\n  AND ')}`;
}

/**
 * Per job (alias `cs`, joined on `j`): hires (all time), candidates still in
 * the pipeline, plus `extra` aggregates over `cb` (candidateBase rows).
 */
export function candidateStatsByJob(ctx: HiringSourceContext, extra: readonly string[] = []) {
  return `LEFT JOIN (
  SELECT cb.job_listing_id,
    COUNT(*) FILTER (WHERE cb.hired_at IS NOT NULL) AS hired_total,
    COUNT(*) FILTER (WHERE cb.hired_at IS NULL AND NOT cb.is_rejected) AS active_candidates${extra
      .map((sql) => `,\n    ${sql}`)
      .join('')}
  FROM (${candidateBase(ctx, { sources: false })}) cb
  GROUP BY cb.job_listing_id
) cs ON cs.job_listing_id = j.job_listing_id`;
}

/**
 * One row per (not deleted) job of the company with its department, hiring
 * manager and recruiters. Department and job filters always apply.
 */
export function jobBase(
  ctx: HiringSourceContext,
  {
    select = [],
    joins = [],
    where = [],
  }: { select?: string[]; joins?: string[]; where?: string[] },
): string {
  return `SELECT j.job_listing_id, j.job_code, j.job_title, j.status AS job_status, j.location,
  j.no_of_positions, j.created_at AS posted_at, j.target_hire_date, j.department_id,
  COALESCE(d.name, 'No department') AS department_name, j.recruiter_ids,
  ${userName('hm')} AS hiring_manager, rec.recruiters${select.map((sql) => `,\n  ${sql}`).join('')}
FROM job_listings j
LEFT JOIN departments d ON d.id = j.department_id
${userJoin('j.hiring_manager_id', 'hm')}
LEFT JOIN LATERAL (
  SELECT STRING_AGG(${userName('ru')}, ', ' ORDER BY ${userName('ru')}) AS recruiters
  FROM "user" ru
  LEFT JOIN user_info rui ON rui.user_id = ru.user_id AND rui.deleted_at IS NULL
  WHERE ru.user_id = ANY(COALESCE(j.recruiter_ids, ARRAY[]::uuid[]))
) rec ON TRUE
${joins.join('\n')}
WHERE ${[
    'j.company_id = $1::uuid',
    'j.deleted_at IS NULL',
    ctx.departmentMatch('j.department_id'),
    ctx.jobMatch('j.job_listing_id'),
    ...where,
  ].join('\n  AND ')}`;
}

/** Jobs that are live in Hire: published or on hold. */
export const OPEN_JOB = `j.status IN ('PUBLISHED', 'HOLD')`;

/**
 * Archive events (alias-free columns): archived_at, stage_name, display_order,
 * reason, job and department. Uses the history's job, else the candidate's.
 */
export function archiveEvents(ctx: HiringSourceContext): string {
  return `SELECT ah.candidate_archive_history_id, ah.candidate_id, ah.created_at AS archived_at,
  COALESCE(NULLIF(TRIM(s.name), ''), INITCAP(REPLACE(NULLIF(TRIM(ah.stage), ''), '_', ' ')), 'Unknown stage') AS stage_name,
  COALESCE(s.display_order, 0) AS display_order,
  COALESCE(NULLIF(TRIM(ar.name), ''), 'No reason given') AS reason,
  j.job_listing_id, j.job_title, COALESCE(d.name, 'No department') AS department_name
FROM candidate_archive_history ah
JOIN candidates c ON c.candidate_id = ah.candidate_id AND c.deleted_at IS NULL
JOIN job_listings j ON j.job_listing_id = COALESCE(ah.job_listing_id, c.job_listing_id)
  AND j.company_id = $1::uuid AND j.deleted_at IS NULL
LEFT JOIN departments d ON d.id = j.department_id
LEFT JOIN job_pipeline_stages s ON s.job_pipeline_stage_id = ah.pipeline_stage_id
LEFT JOIN archive_reasons ar ON ar.archive_reason_id = ah.archive_reason_id
WHERE ${[
    'ah.company_id = $1::uuid',
    'ah.deleted_at IS NULL',
    `ah.action = 'ARCHIVED'`,
    ctx.dateMatch('ah.created_at'),
    ctx.departmentMatch('j.department_id'),
    ctx.jobMatch('j.job_listing_id'),
  ].join('\n  AND ')}`;
}
