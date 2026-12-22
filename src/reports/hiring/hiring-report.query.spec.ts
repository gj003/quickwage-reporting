import { describe, expect, it, vi } from 'vitest';
import {
  HiringDatePreset,
  HiringInsightSection,
  HiringInsightType as T,
  type HiringReportFiltersDTO,
} from './dto/hiring-report.dto';
import {
  HIRING_INSIGHT_DEFINITIONS,
  UNAVAILABLE_HIRING_INSIGHTS,
  getHiringInsightDefinition,
} from './hiring-report.definitions';
import {
  buildHiringSummaryQuery,
  buildHiringTableQuery,
  parseHiringReportFilters,
  resolvePreset,
  toFileRow,
  toJsonRow,
} from './hiring-report.query';
import { HiringReportService, buildChart } from './hiring-report.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const JOB = 'aaaaaaaa-1111-4111-8111-111111111111';
const RECRUITER = 'bbbbbbbb-1111-4111-8111-111111111111';
const TODAY = '2026-12-21';

/** Every filter an insight accepts, set. */
function allFilters(type: T): HiringReportFiltersDTO {
  const definition = getHiringInsightDefinition(type);
  const dto: HiringReportFiltersDTO = {};
  if (definition.filters.includes('date_range'))
    Object.assign(dto, { from_date: '2026-09-22', to_date: TODAY });
  if (definition.filters.includes('department_ids')) dto.department_ids = '3,7';
  if (definition.filters.includes('job_listing_ids')) dto.job_listing_ids = JOB;
  if (definition.filters.includes('recruiter_ids')) dto.recruiter_ids = RECRUITER;
  if (definition.filters.includes('sources')) dto.sources = 'Naukri Job Posts,Linkedin';
  if (definition.filters.includes('search')) dto.search = '50%_off';
  return dto;
}

/** Highest $n placeholder used in a statement. */
const maxPlaceholder = (sql: string) =>
  Math.max(0, ...[...sql.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])));

describe('hiring insight filters', () => {
  const sources = getHiringInsightDefinition(T.APPLICATIONS_FROM_SOURCES);

  it('defaults to the last 3 months and resolves presets', () => {
    expect(parseHiringReportFilters(sources, {}, TODAY)).toMatchObject({
      from_date: '2026-09-22',
      to_date: TODAY,
    });
    expect(
      parseHiringReportFilters(sources, { date_preset: HiringDatePreset.LAST_30_DAYS }, TODAY),
    ).toMatchObject({ from_date: '2026-11-22', to_date: TODAY });
    for (const preset of Object.values(HiringDatePreset))
      if (preset !== HiringDatePreset.CUSTOM) expect(resolvePreset(preset, TODAY)).toBeDefined();
  });

  it('closes open-ended custom ranges', () => {
    expect(parseHiringReportFilters(sources, { from_date: '2026-12-01' }, TODAY)).toMatchObject({
      from_date: '2026-12-01',
      to_date: TODAY,
    });
    expect(parseHiringReportFilters(sources, { to_date: '2026-12-01' }, TODAY)).toMatchObject({
      from_date: '1900-01-01',
      to_date: '2026-12-01',
    });
  });

  it('rejects presets mixed with dates, unsupported and missing filters', () => {
    expect(() =>
      parseHiringReportFilters(sources, {
        date_preset: HiringDatePreset.LAST_7_DAYS,
        from_date: '2026-12-01',
      }),
    ).toThrow('Use either date_preset');
    expect(() => parseHiringReportFilters(sources, { recruiter_ids: RECRUITER })).toThrow(
      'does not support filter(s): recruiter_ids',
    );
    expect(() =>
      parseHiringReportFilters(getHiringInsightDefinition(T.OPEN_POSITIONS), {
        from_date: '2026-12-01',
      }),
    ).toThrow('does not support filter(s): from_date');
    expect(() =>
      parseHiringReportFilters(getHiringInsightDefinition(T.INDIVIDUAL_RECRUITER_REPORT), {}),
    ).toThrow('Please select Recruiter and click run');
  });

  it('normalises multi-select values', () => {
    expect(
      parseHiringReportFilters(sources, {
        department_ids: '3,7,3',
        sources: ' Naukri Job Posts ,LinkedIn',
        job_listing_ids: JOB.toUpperCase(),
      }),
    ).toMatchObject({
      department_ids: [3, 7],
      sources: ['naukri job posts', 'linkedin'],
      job_listing_ids: [JOB],
    });
  });

  it('has no date range for snapshot insights', () => {
    expect(
      parseHiringReportFilters(getHiringInsightDefinition(T.OPEN_POSITIONS), {}),
    ).toMatchObject({ from_date: undefined, to_date: undefined });
  });
});

describe('hiring insight SQL', () => {
  it.each([...HIRING_INSIGHT_DEFINITIONS.keys()])(
    '%s binds every placeholder it uses (and nothing else)',
    (type) => {
      const definition = getHiringInsightDefinition(type);
      const filters = parseHiringReportFilters(definition, allFilters(type), TODAY);
      const table = buildHiringTableQuery(definition, COMPANY, filters, {
        page: { limit: 10, offset: 20 },
      });
      const summary = buildHiringSummaryQuery(definition, COMPANY, filters);
      for (const query of [table.rows, table.count, summary]) {
        expect(maxPlaceholder(query.sql)).toBe(query.params.length);
        expect(query.params[0]).toBe(COMPANY);
      }
      // Filter values are bound, never inlined.
      for (const query of [table.rows, summary]) {
        expect(query.sql).not.toContain('Naukri');
        expect(query.sql).not.toContain(JOB);
        expect(query.sql).not.toContain('50%_off');
      }
      expect(table.rows.sql).toMatch(/LIMIT \$\d+ OFFSET \$\d+$/);
      expect(table.count.sql).not.toMatch(/OFFSET \$\d+$/);
    },
  );

  it('escapes LIKE wildcards in search', () => {
    const definition = getHiringInsightDefinition(T.APPLICATIONS_FROM_SOURCES);
    const filters = parseHiringReportFilters(definition, { search: '50%_off' }, TODAY);
    const { rows } = buildHiringTableQuery(definition, COMPANY, filters);
    expect(rows.params).toContain('%50\\%\\_off%');
    expect(rows.sql).toContain('r.source_name ILIKE');
  });

  it('applies the source filter case-insensitively on the resolved source name', () => {
    const definition = getHiringInsightDefinition(T.APPLICATIONS_FROM_SOURCES);
    const filters = parseHiringReportFilters(definition, { sources: 'LinkedIn' }, TODAY);
    const { rows } = buildHiringTableQuery(definition, COMPANY, filters);
    expect(rows.sql).toContain('LOWER(so.source_name) = ANY(');
    expect(rows.params).toContainEqual(['linkedin']);
  });
});

describe('hiring insight rows and charts', () => {
  const sources = getHiringInsightDefinition(T.APPLICATIONS_FROM_SOURCES);
  const raw = {
    source: 'Naukri Job Posts',
    source_category: 'Job Boards',
    sourced: '339',
    hired: '0',
    hired_conversion_percent: '0.00',
    rejection_percent: '5.90',
  };

  it('shapes JSON and file rows', () => {
    expect(toJsonRow(sources, raw)).toEqual({
      source: 'Naukri Job Posts',
      source_category: 'Job Boards',
      sourced: 339,
      hired: 0,
      hired_conversion_percent: 0,
      rejection_percent: 5.9,
    });
    expect(toJsonRow(sources, raw, ['sourced', 'source'])).toEqual({
      sourced: 339,
      source: 'Naukri Job Posts',
    });
    expect(toFileRow(sources, raw)).toMatchObject({
      Source: 'Naukri Job Posts',
      'Hired Conversion %': '0%',
      'Rejection %': '5.9%',
    });
    const hired = getHiringInsightDefinition(T.HIRED_POSITIONS);
    expect(toFileRow(hired, { hired_on: '2026-12-17', days_to_hire: null })).toMatchObject({
      'Hired On': '17 Dec 2026',
      'Time to Hire (Days)': '',
    });
  });

  const rows = [
    { source: 'Naukri Job Posts', sourced: 339, hired: 0 },
    { source: 'General', sourced: 94, hired: 0 },
    { source: 'Linkedin', sourced: 16, hired: 0 },
    { source: 'Indeed Job Posts', sourced: 1, hired: 0 },
  ];

  it('builds the Sourced / Hired donut and most / least sourced highlights', () => {
    expect(buildChart(sources.chart, rows)).toMatchObject({
      kind: 'donut',
      category_key: 'source',
      series: [
        { key: 'sourced', label: 'Sourced' },
        { key: 'hired', label: 'Hired' },
      ],
      data: rows,
    });
    expect(sources.highlights(rows)).toEqual([
      expect.objectContaining({
        key: 'most_sourced_from',
        value: 339,
        text: '339 candidates sourced from Naukri Job Posts',
      }),
      expect.objectContaining({
        key: 'least_sourced_from',
        value: 1,
        text: '1 candidate sourced from Indeed Job Posts',
      }),
      expect.objectContaining({ key: 'most_hired_from', value: null }),
    ]);
    expect(sources.highlights([])[0]).toMatchObject({
      value: null,
      text: 'No candidates sourced in this period',
    });
  });

  it('pivots totals rows and caps bar charts', () => {
    const offers = getHiringInsightDefinition(T.OFFER_ACCEPTANCE_RATE);
    const totals = {
      offers_released: 10,
      accepted: 6,
      declined: 2,
      pending: 1,
      revoked: 1,
      acceptance_rate: 60,
    };
    expect(buildChart(offers.chart, [totals]).data).toEqual([
      { status: 'Accepted', key: 'accepted', value: 6 },
      { status: 'Declined', key: 'declined', value: 2 },
      { status: 'Awaiting Response', key: 'pending', value: 1 },
      { status: 'Revoked', key: 'revoked', value: 1 },
    ]);
    expect(offers.highlights([totals])[0]).toMatchObject({ value: 60 });
    expect(offers.highlights([])[0]).toMatchObject({ value: 0 });

    const referrals = getHiringInsightDefinition(T.REFERRALS);
    const many = Array.from({ length: 15 }, (_, i) => ({
      referred_by: `R${i}`,
      referrals: 15 - i,
      hired: 0,
    }));
    expect(buildChart(referrals.chart, many).data).toHaveLength(10);
  });

  it('computes funnel conversion and the biggest drop-off', () => {
    const funnel = getHiringInsightDefinition(T.RECRUITMENT_FUNNEL);
    const steps = [
      { stage: 'Sourced', candidates: 100, dropped: 0 },
      { stage: 'Screening', candidates: 40, dropped: 60 },
      { stage: 'Interview', candidates: 20, dropped: 20 },
      { stage: 'Hired', candidates: 5, dropped: 15 },
    ];
    expect(funnel.highlights(steps)).toEqual([
      expect.objectContaining({ value: 5, text: '5 hires from 100 candidates (5%)' }),
      expect.objectContaining({ value: 60, text: '60 candidates did not reach Screening' }),
    ]);
  });
});

describe('hiring insight catalog', () => {
  const service = new HiringReportService({} as never);
  const PAGE = { page: 1, limit: 50, skip: 0 };
  const page = PAGE as never;

  it('lists every insight of the navigation, in order, with sections', () => {
    const catalog = service.catalog(page);
    expect(catalog.total).toBe(Object.values(T).length);
    expect(catalog.list.map((item) => item.type)).toEqual(Object.values(T));
    expect(catalog.list[0]).toMatchObject({
      section: HiringInsightSection.SOURCING_EFFICIENCY,
      section_label: 'Sourcing Efficiency',
      available: true,
      chart_kind: 'donut',
      columns: [
        'Source',
        'Source Category',
        'Sourced',
        'Hired',
        'Hired Conversion %',
        'Rejection %',
      ],
    });
    expect(catalog.list.find((item) => item.type === T.CAREER_SITES_TRAFFIC)).toMatchObject({
      available: false,
      unavailable_reason: expect.stringContaining('career site visits'),
    });
    expect(service.catalog({ ...PAGE, search: 'recruiter performance' } as never).total).toBe(6);
  });

  it('offers only runnable insights to downloads and schedules', () => {
    expect(service.reports()).toHaveLength(HIRING_INSIGHT_DEFINITIONS.size);
    expect(service.reports().map((r) => r.type)).not.toContain(T.CAREER_SITES_TRAFFIC);
    expect(UNAVAILABLE_HIRING_INSIGHTS.has(T.CAREER_SITES_TRAFFIC)).toBe(true);
    expect(() => service.assertAvailable(T.CAREER_SITES_TRAFFIC)).toThrow('not available yet');
    expect(service.columns(T.APPLICATIONS_FROM_SOURCES).map((c) => c.key)).toEqual([
      'source',
      'source_category',
      'sourced',
      'hired',
      'hired_conversion_percent',
      'rejection_percent',
    ]);
  });

  it('validates saved view / schedule selections', async () => {
    await expect(service.validateSelection(T.INDIVIDUAL_RECRUITER_REPORT, {})).rejects.toThrow(
      'Please select Recruiter and click run',
    );
    await expect(
      service.validateSelection(T.APPLICATIONS_FROM_SOURCES, { unknown_filter: 1 }),
    ).rejects.toThrow();
    expect(
      await service.validateSelection(
        T.APPLICATIONS_FROM_SOURCES,
        { date_preset: HiringDatePreset.LAST_30_DAYS, sources: 'Linkedin' },
        ['source', 'hired'],
      ),
    ).toEqual({
      filters: { date_preset: HiringDatePreset.LAST_30_DAYS, sources: 'Linkedin' },
      columns: ['source', 'hired'],
    });
  });
});
