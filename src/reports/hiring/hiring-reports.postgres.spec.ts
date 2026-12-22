import * as fs from 'fs';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { applyAdditions } from '../../../scripts/apply-initial-schema.cjs';
import { HiringInsightType as T, type HiringReportRequestDTO } from './dto/hiring-report.dto';
import { HIRING_INSIGHT_DEFINITIONS } from './hiring-report.definitions';
import { HiringReportService } from './hiring-report.service';

// entity-mapping require()s TS entity files, which Vitest cannot; entities are
// imported below instead.
vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

/**
 * Runs every hiring insight's SQL against a real PostgreSQL schema built from
 * all entities. Opt-in:
 * REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://.../<name containing "test">
 */
const COMPANY = '22222222-2222-4222-8222-222222222222';
const OTHER_COMPANY = '44444444-4444-4444-8444-444444444444';
const RECRUITER = '11111111-1111-4111-8111-111111111111';
const REFERRER = '55555555-5555-4555-8555-555555555555';
const PANEL = '66666666-6666-4666-8666-666666666666';
const OTHER_USER = '33333333-3333-4333-8333-333333333333';

const JOB_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const JOB_B = 'aaaaaaaa-0000-4000-8000-00000000000b';
const JOB_OTHER = 'aaaaaaaa-0000-4000-8000-00000000000c';
const STAGE = (n: number) => `bbbbbbbb-0000-4000-8000-00000000000${n}`;
const OTHER_STAGE = 'bbbbbbbb-0000-4000-8000-000000000099';
const CAND = (n: number) => `cccccccc-0000-4000-8000-00000000000${n}`;
const JOB_BOARDS = 'dddddddd-0000-4000-8000-000000000001';
const NOT_QUALIFIED = 'eeeeeeee-0000-4000-8000-000000000001';
const SURVEY = 'ffffffff-0000-4000-8000-000000000001';
const FLOW = '99999999-0000-4000-8000-000000000001';

const page = (extra: Partial<HiringReportRequestDTO> = {}) =>
  ({ page: 1, limit: 50, ...extra }) as HiringReportRequestDTO;

const NOW = Date.now();
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

describe.skipIf(process.env.REPORTING_POSTGRES_TESTS !== '1')(
  'hiring insights on PostgreSQL',
  () => {
    let setup: DataSource;
    let db: DataSource;
    let reports: HiringReportService;
    const schema = `hiring_reports_test_${process.pid}`;
    let code = 0;

    const insert = async (table: string, row: Record<string, unknown>) => {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO "${schema}"."${table}" (${keys.map((k) => `"${k}"`).join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
        Object.values(row),
      );
    };
    const run = (type: T, extra: Partial<HiringReportRequestDTO> = {}) =>
      reports.run(type, COMPANY, page(extra));

    beforeAll(async () => {
      const url = process.env.REPORTING_TEST_DATABASE_URL;
      if (!url || !new URL(url).pathname.includes('test'))
        throw new Error('Explicit test database URL required');

      const dir = path.join(__dirname, '../../database/entities');
      const entities: unknown[] = [];
      for (const file of fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.entity.ts'))
        .sort())
        entities.push(...Object.values(await import(path.join(dir, file))));

      setup = await new DataSource({ type: 'postgres', url }).initialize();
      await setup.query(`CREATE SCHEMA "${schema}"`);
      db = await new DataSource({
        type: 'postgres',
        url,
        schema,
        entities: entities as never,
        synchronize: false,
        extra: { options: `-c search_path=${schema},public` },
      }).initialize();
      await applyAdditions(db);

      for (const id of [COMPANY, OTHER_COMPANY])
        await insert('companies', { id, company_code: `C-${id.slice(0, 4)}` });
      await insert('departments', {
        id: 1,
        name: 'Engineering',
        company_id: COMPANY,
        business_unit_id: 1,
      });
      await insert('departments', {
        id: 2,
        name: 'Sales',
        company_id: COMPANY,
        business_unit_id: 1,
      });
      for (const [user_id, company_id, emp_id, first_name, last_name] of [
        [RECRUITER, COMPANY, 'E1', 'Rita', 'Recruiter'],
        [REFERRER, COMPANY, 'E2', 'Ravi', 'Referrer'],
        [PANEL, COMPANY, 'E3', 'Priya', 'Panel'],
        [OTHER_USER, OTHER_COMPANY, 'E1', 'Other', 'Tenant'],
      ] as const) {
        await insert('user', { user_id, company_id, emp_id, email: `${first_name}@test.local` });
        await insert('user_info', { user_id, first_name, last_name });
      }

      const job = (row: Record<string, unknown>) =>
        insert('job_listings', {
          company_id: COMPANY,
          created_by: RECRUITER,
          status: 'PUBLISHED',
          employment_type: 'FULLTIME',
          experience_level: '3-5 years',
          location: 'Bengaluru',
          ...row,
        });
      await job({
        job_listing_id: JOB_A,
        job_code: 'JOB-A',
        job_title: 'Backend Engineer',
        department_id: 1,
        no_of_positions: 2,
        recruiter_ids: [RECRUITER],
        hiring_manager_id: RECRUITER,
        created_at: daysAgo(30),
      });
      await job({
        job_listing_id: JOB_B,
        job_code: 'JOB-B',
        job_title: 'Sales Lead',
        department_id: 2,
        no_of_positions: 1,
        created_at: daysAgo(60),
      });
      await job({
        job_listing_id: JOB_OTHER,
        job_code: 'JOB-X',
        job_title: 'Other Tenant Job',
        company_id: OTHER_COMPANY,
        created_by: OTHER_USER,
        no_of_positions: 1,
        created_at: daysAgo(10),
      });

      // Default pipeline: only Pre-boarding and Hired are keyed.
      const stages: [number, string, string | null][] = [
        [1, 'Applied', null],
        [2, 'Phone Screen', null],
        [3, 'Technical Interview', null],
        [4, 'Offer', null],
        [5, 'Pre-boarding', 'PRE_BOARDING'],
        [6, 'Hired', 'HIRED'],
      ];
      for (const [n, name, stage_key] of stages)
        await insert('job_pipeline_stages', {
          job_pipeline_stage_id: STAGE(n),
          job_pipeline_stage_code: `JPS-${n}`,
          company_id: COMPANY,
          job_listing_id: JOB_A,
          name,
          stage_key,
          display_order: n,
        });
      await insert('job_pipeline_stages', {
        job_pipeline_stage_id: OTHER_STAGE,
        job_pipeline_stage_code: 'JPS-X',
        company_id: OTHER_COMPANY,
        job_listing_id: JOB_OTHER,
        name: 'Applied',
        display_order: 1,
      });

      await insert('recruitment_source_categories', {
        recruitment_source_category_id: JOB_BOARDS,
        source_category_code: 'SC-1',
        company_id: COMPANY,
        name: 'Job Boards',
      });
      for (const [n, name] of [
        [1, 'Naukri Job Posts'],
        [2, 'Linkedin'],
      ] as const)
        await insert('recruitment_sources', {
          source_code: `SOURCE_${n}`,
          company_id: COMPANY,
          recruitment_source_category_id: JOB_BOARDS,
          name,
        });
      await insert('archive_reasons', {
        archive_reason_id: NOT_QUALIFIED,
        archive_reason_code: 'AR-1',
        company_id: COMPANY,
        name: 'Not qualified',
        applies_to: 'CANDIDATE',
      });

      const candidate = (n: number, row: Record<string, unknown>) =>
        insert('candidates', {
          candidate_id: CAND(n),
          candidate_code: `CAND-${n}`,
          company_id: COMPANY,
          job_listing_id: JOB_A,
          first_name: `Candidate`,
          last_name: `${n}`,
          email: `c${n}@test.local`,
          mobile: `90000000${n}0`,
          ...row,
        });
      const move = (n: number, from: number | null, to: number, days: number) =>
        insert('candidate_stage_history', {
          candidate_stage_history_code: `CSH-${++code}`,
          company_id: COMPANY,
          candidate_id: CAND(n),
          from_pipeline_stage_id: from ? STAGE(from) : null,
          to_pipeline_stage_id: STAGE(to),
          moved_by: RECRUITER,
          created_at: daysAgo(days),
        });

      // 1: Naukri, added 10 days ago, Applied > Phone Screen > Interview > Hired (8 days to hire).
      await candidate(1, {
        source: 'Naukri Job Posts',
        sourced_by: RECRUITER,
        pipeline_stage_id: STAGE(6),
        created_at: daysAgo(10),
      });
      await move(1, 1, 2, 8);
      await move(1, 2, 3, 6);
      await move(1, 3, 6, 2);
      // 2: Naukri (typed in lower case), archived at Applied: a direct reject.
      await candidate(2, {
        source: 'naukri job posts',
        status: 'ARCHIVED',
        archived_at: daysAgo(5),
        archive_reason_id: NOT_QUALIFIED,
        created_at: daysAgo(9),
      });
      await insert('candidate_archive_history', {
        archive_history_code: 'CA-1',
        company_id: COMPANY,
        candidate_id: CAND(2),
        action: 'ARCHIVED',
        archive_reason_id: NOT_QUALIFIED,
        job_listing_id: JOB_A,
        stage: 'SOURCED',
        pipeline_stage_id: STAGE(1),
        actor_id: RECRUITER,
        created_at: daysAgo(5),
      });
      // 3: Linkedin, in Phone Screen since 5 days.
      await candidate(3, {
        source: 'Linkedin',
        sourced_by: RECRUITER,
        pipeline_stage_id: STAGE(2),
        created_at: daysAgo(7),
      });
      await move(3, 1, 2, 5);
      // 4: Career portal (a code, no configured source), referred by Ravi.
      await candidate(4, {
        source: 'CAREER_PORTAL',
        referred_by: REFERRER,
        pipeline_stage_id: STAGE(1),
        created_at: daysAgo(3),
      });
      // 5: added before the period; 6: other tenant; 7: deleted.
      await candidate(5, {
        source: 'Naukri Job Posts',
        sourced_by: RECRUITER,
        pipeline_stage_id: STAGE(1),
        created_at: daysAgo(200),
      });
      await candidate(6, {
        company_id: OTHER_COMPANY,
        job_listing_id: JOB_OTHER,
        source: 'Naukri Job Posts',
        pipeline_stage_id: OTHER_STAGE,
        created_at: daysAgo(2),
      });
      await candidate(7, {
        source: 'Naukri Job Posts',
        pipeline_stage_id: STAGE(1),
        created_at: daysAgo(2),
        deleted_at: daysAgo(1),
      });

      // Completed interview of candidate 1, Priya on the panel, feedback submitted.
      await insert('interviews', {
        interview_code: 'INT-1',
        candidate_id: CAND(1),
        job_listing_id: JOB_A,
        flow_id: FLOW,
        stage_id: FLOW,
        title: 'Technical round',
        start_at: daysAgo(4),
        end_at: daysAgo(4),
        duration_min: 60,
        location_type: 'meet',
        status: 'completed',
        interviewers_json: JSON.stringify([
          { user_id: PANEL, name: 'Priya P', email: 'Priya@test.local' },
          { name: 'External Panelist', email: 'ext@vendor.test' },
        ]),
        company_id: COMPANY,
        organiser_user_id: RECRUITER,
        created_at: daysAgo(6),
      });
      const [{ interview_id }] = (await db.query(
        `SELECT interview_id FROM "${schema}".interviews WHERE interview_code = 'INT-1'`,
      )) as { interview_id: number }[];
      await insert('interview_scores', {
        score_code: 'SC-1',
        interview_id,
        interviewer_id: PANEL,
        scorecard_id: 1,
        answers_json: '[]',
        overall_rating: 4,
        recommendation: 'hire',
      });

      // Offers: candidate 1 accepted, candidate 3 declined, a draft (not released).
      for (const [n, candidateNo, status, days] of [
        [1, 1, 'ACCEPTED', 5],
        [2, 3, 'DECLINED', 4],
        [3, 4, 'DRAFT', 1],
      ] as const) {
        const preboarding_id = `abababab-0000-4000-8000-00000000000${n}`;
        await insert('preboardings', {
          preboarding_id,
          company_id: COMPANY,
          job_listing_id: JOB_A,
          candidate_id: CAND(candidateNo),
          first_name: 'Candidate',
          last_name: `${candidateNo}`,
          personal_email: `c${candidateNo}@test.local`,
          department_id: 1,
        });
        await insert('preboarding_offers', {
          preboarding_offer_code: `OFFER-${n}`,
          company_id: COMPANY,
          preboarding_id,
          status,
          created_at: daysAgo(days),
        });
      }

      await insert('candidate_surveys', {
        candidate_survey_id: SURVEY,
        survey_code: 'SURVEY-1',
        company_id: COMPANY,
        name: 'Candidate experience',
        questions_json: '[]',
        status: 'ACTIVE',
      });
      for (const n of [1, 3])
        await insert('candidate_survey_invitations', {
          invitation_code: `INV-${n}`,
          company_id: COMPANY,
          candidate_survey_id: SURVEY,
          candidate_id: CAND(n),
          status: 'QUEUED',
          scheduled_at: daysAgo(2),
          survey_link: 'https://example.test/survey',
          created_at: daysAgo(2),
        });
      await insert('candidate_survey_responses', {
        response_code: 'RESP-1',
        survey_id: SURVEY,
        candidate_id: 1,
        requisition_id: 1,
        answers_json: '[]',
        submitted_at: daysAgo(1),
      });

      reports = new HiringReportService(db);
    }, 300_000);

    afterAll(async () => {
      if (db?.isInitialized) await db.destroy();
      if (setup?.isInitialized) {
        await setup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await setup.destroy();
      }
    });

    it.each([...HIRING_INSIGHT_DEFINITIONS.keys()])('%s runs with every filter', async (type) => {
      const definition = HIRING_INSIGHT_DEFINITIONS.get(type)!;
      const filters: Partial<HiringReportRequestDTO> = {};
      if (definition.filters.includes('department_ids')) filters.department_ids = '1';
      if (definition.filters.includes('job_listing_ids')) filters.job_listing_ids = JOB_A;
      if (definition.filters.includes('recruiter_ids')) filters.recruiter_ids = RECRUITER;
      if (definition.filters.includes('sources')) filters.sources = 'Naukri Job Posts';
      if (definition.filters.includes('search')) filters.search = 'e';
      const result = await run(type, filters);
      expect(result.total).toBe(result.list.length);
      expect(result.insights?.chart?.kind).toBe(definition.chart.kind);
      expect(result.insights?.highlights.length).toBeGreaterThan(0);
    });

    it('Applications from sources: matches sources by name, any case, within the period', async () => {
      const result = await run(T.APPLICATIONS_FROM_SOURCES);
      expect(result.period).toBeTruthy();
      expect(result.list).toEqual([
        {
          source: 'Naukri Job Posts',
          source_category: 'Job Boards',
          sourced: 2,
          hired: 1,
          hired_conversion_percent: 50,
          rejection_percent: 50,
        },
        {
          source: 'Career Portal',
          source_category: 'Referrals',
          sourced: 1,
          hired: 0,
          hired_conversion_percent: 0,
          rejection_percent: 0,
        },
        {
          source: 'Linkedin',
          source_category: 'Job Boards',
          sourced: 1,
          hired: 0,
          hired_conversion_percent: 0,
          rejection_percent: 0,
        },
      ]);
      expect(result.insights!.highlights.map((h) => h.text)).toEqual([
        '2 candidates sourced from Naukri Job Posts',
        '1 candidate sourced from Career Portal',
        '1 candidate hired from Naukri Job Posts',
      ]);
      expect(result.insights!.chart!.data).toHaveLength(3);

      const linkedin = await run(T.APPLICATIONS_FROM_SOURCES, { sources: 'LINKEDIN' });
      expect(linkedin.list.map((row) => row.source)).toEqual(['Linkedin']);
      const paged = await run(T.APPLICATIONS_FROM_SOURCES, {
        limit: 1,
        page: 2,
        insights: 'false',
      });
      expect(paged).toMatchObject({ total: 3, pages: 3, insights: null });
      expect(paged.list).toEqual([expect.objectContaining({ source: 'Career Portal' })]);
    });

    it('Source to hire conversion and direct rejects', async () => {
      const conversion = await run(T.SOURCE_TO_HIRE_CONVERSION);
      expect(conversion.list[0]).toMatchObject({
        source: 'Naukri Job Posts',
        sourced: 2,
        screened: 1,
        interviewed: 1,
        offered: 1,
        hired: 1,
        source_to_hire_percent: 50,
      });
      const rejects = await run(T.DIRECT_REJECTS_FROM_SOURCING_STAGE);
      expect(rejects.list[0]).toMatchObject({
        source: 'Naukri Job Posts',
        direct_rejects: 1,
        direct_reject_percent: 50,
      });
      expect(rejects.insights!.highlights[0].value).toBe(1);
    });

    it('Recruitment funnel', async () => {
      const funnel = await run(T.RECRUITMENT_FUNNEL);
      expect(funnel.list.map((row) => [row.stage, row.candidates, row.dropped])).toEqual([
        ['Sourced', 4, 0],
        ['Screening', 2, 2],
        ['Interview', 1, 1],
        ['Offer', 1, 0],
        ['Pre-boarding', 1, 0],
        ['Hired', 1, 0],
      ]);
      expect(funnel.list[1]).toMatchObject({
        percent_of_sourced: 50,
        conversion_from_previous_percent: 50,
      });
      expect(funnel.insights!.highlights[0]).toMatchObject({ value: 25 });
    });

    it('Time to hire and hired positions', async () => {
      const time = await run(T.TIME_TO_HIRE);
      expect(time.list).toEqual([
        expect.objectContaining({ job_code: 'JOB-A', hires: 1, average_days_to_hire: 8 }),
      ]);
      expect(time.insights!.highlights[0]).toMatchObject({ value: 8 });
      const hired = await run(T.HIRED_POSITIONS);
      expect(hired.list).toEqual([
        expect.objectContaining({
          candidate_id: 'CAND-1',
          candidate_name: 'Candidate 1',
          department: 'Engineering',
          source: 'Naukri Job Posts',
          days_to_hire: 8,
        }),
      ]);
    });

    it('Open positions and jobs with no activity', async () => {
      const open = await run(T.OPEN_POSITIONS);
      expect(open.period).toBeNull();
      expect(
        open.list.map((row) => [
          row.job_code,
          row.positions,
          row.hired,
          row.open_positions,
          row.active_candidates,
        ]),
      ).toEqual([
        ['JOB-B', 1, 0, 1, 0],
        ['JOB-A', 2, 1, 1, 3],
      ]);
      expect(open.list[1]).toMatchObject({
        hiring_manager: 'Rita Recruiter',
        recruiters: 'Rita Recruiter',
      });
      expect(open.insights!.highlights[0]).toMatchObject({ value: 2 });

      const inactive = await run(T.JOBS_WITH_NO_ACTIVITY);
      expect(inactive.list).toEqual([
        expect.objectContaining({
          job_code: 'JOB-B',
          last_activity_on: null,
          recruiters: 'Not assigned',
        }),
      ]);
      expect(Number(inactive.list[0].days_without_activity)).toBeGreaterThanOrEqual(59.9);
    });

    it('Offer acceptance rate counts released offers only', async () => {
      const offers = await run(T.OFFER_ACCEPTANCE_RATE);
      expect(offers.list).toEqual([
        expect.objectContaining({
          job_title: 'Backend Engineer',
          offers_released: 2,
          accepted: 1,
          declined: 1,
          acceptance_rate: 50,
        }),
      ]);
      expect(offers.insights!.chart!.data[0]).toMatchObject({ status: 'Accepted', value: 1 });
    });

    it('Pipeline movement and time spent at each stage', async () => {
      const movement = await run(T.CANDIDATE_PIPELINE_MOVEMENT);
      expect(movement.list.map((r) => [r.stage, r.moved_in, r.moved_out, r.archived])).toEqual([
        ['Applied', 0, 2, 1],
        ['Phone Screen', 2, 1, 0],
        ['Technical Interview', 1, 1, 0],
        ['Hired', 1, 0, 0],
      ]);
      const time = await run(T.TIME_SPENT_AT_EACH_STAGE);
      expect(time.list.map((r) => [r.stage, r.candidates, r.average_days])).toEqual([
        ['Applied', 2, 2],
        ['Phone Screen', 1, 2],
        ['Technical Interview', 1, 4],
      ]);
      expect(time.insights!.highlights[0]).toMatchObject({ value: 4 });
    });

    it('Referrals, positions closed, recruiter effort and the individual recruiter report', async () => {
      expect((await run(T.REFERRALS)).list).toEqual([
        expect.objectContaining({
          employee_number: 'E2',
          referred_by: 'Ravi Referrer',
          referrals: 1,
          in_progress: 1,
        }),
      ]);
      expect((await run(T.POSITIONS_CLOSED)).list).toEqual([
        expect.objectContaining({
          recruiter: 'Rita Recruiter',
          positions_closed: 1,
          average_days_to_hire: 8,
        }),
      ]);
      expect((await run(T.RECRUITER_EFFORT)).list).toEqual([
        expect.objectContaining({
          recruiter: 'Rita Recruiter',
          candidates_sourced: 2,
          stage_moves: 4,
          interviews_scheduled: 1,
          candidates_archived: 1,
          total_actions: 8,
        }),
      ]);
      const individual = await run(T.INDIVIDUAL_RECRUITER_REPORT, { recruiter_ids: RECRUITER });
      expect(individual.list).toEqual([
        expect.objectContaining({
          job_code: 'JOB-A',
          candidates: 4,
          interviewed: 1,
          offered: 1,
          hired: 1,
          open_positions: 1,
        }),
      ]);
      expect(individual.insights!.chart!.data.map((d) => d.value)).toEqual([4, 1, 1, 1]);
      await expect(run(T.INDIVIDUAL_RECRUITER_REPORT)).rejects.toThrow('Please select Recruiter');
    });

    it("Panel member's activity", async () => {
      const panel = await run(T.PANEL_MEMBERS_ACTIVITY);
      expect(panel.list).toEqual([
        expect.objectContaining({
          panel_member: 'External Panelist',
          interviews: 1,
          completed: 1,
          feedback_submitted: 0,
          feedback_pending: 1,
        }),
        expect.objectContaining({
          employee_number: 'E3',
          panel_member: 'Priya Panel',
          interviews: 1,
          feedback_submitted: 1,
          feedback_pending: 0,
          average_rating: 4,
        }),
      ]);
    });

    it('Archived stages, archive reasons and candidate survey', async () => {
      expect((await run(T.STAGES_WHERE_CANDIDATES_WERE_ARCHIVED)).list).toEqual([
        { stage: 'Applied', candidates_archived: 1, percent_of_archived: 100 },
      ]);
      expect((await run(T.CANDIDATES_ARCHIVED_REASONS)).list).toEqual([
        { reason: 'Not qualified', candidates_archived: 1, percent_of_archived: 100 },
      ]);
      const survey = await run(T.CANDIDATE_SURVEY);
      expect(survey.list).toEqual([
        {
          survey: 'Candidate experience',
          status: 'Active',
          invitations_sent: 2,
          responses: 1,
          response_rate: 50,
        },
      ]);
    });

    it('Career sites traffic is not available; other tenants never show', async () => {
      await expect(run(T.CAREER_SITES_TRAFFIC)).rejects.toThrow('not available yet');
      const options = await reports.filterOptions(COMPANY);
      expect(options.jobs.map((j) => j.label)).toEqual(
        expect.arrayContaining(['Backend Engineer (JOB-A)', 'Sales Lead (JOB-B)']),
      );
      expect(options.jobs.map((j) => j.id)).not.toContain(JOB_OTHER);
      expect(options.recruiters).toEqual([{ id: RECRUITER, label: 'Rita Recruiter' }]);
      expect(options.sources.map((s) => s.label)).toEqual(
        expect.arrayContaining(['Career Portal', 'Linkedin', 'Naukri Job Posts']),
      );
      expect(options.departments).toHaveLength(2);
    });

    it('exports the statistics table with display values', async () => {
      const request = await reports.exportRequest(
        T.APPLICATIONS_FROM_SOURCES,
        { company_id: COMPANY, user_id: RECRUITER },
        'xlsx',
        {},
      );
      const rows: Record<string, unknown>[] = [];
      for await (const row of await request.rows()) rows.push(row);
      expect(rows[0]).toEqual({
        Source: 'Naukri Job Posts',
        'Source Category': 'Job Boards',
        Sourced: 2,
        Hired: 1,
        'Hired Conversion %': '50%',
        'Rejection %': '50%',
      });
    });
  },
);
