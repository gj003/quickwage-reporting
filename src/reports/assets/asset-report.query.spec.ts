import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  AssetRecoveredPreset,
  AssetReportType,
  AssetWarrantyExpiryPreset,
  type AssetReportFiltersDTO,
} from './dto/asset-report.dto';
import { getAssetReportDefinition } from './asset-report.definitions';
import {
  buildAssetReportQuery,
  customColumns,
  filtersForStorage,
  outputColumns,
  parseAssetReportFilters,
  recoveredPresetRange,
  resolveColumnKeys,
  selectableColumns,
  toFileRow,
  toJsonRow,
  warrantyPresetRange,
  withCustomFilterNames,
} from './asset-report.query';

const ALL = getAssetReportDefinition(AssetReportType.ALL_ASSETS);
const BY_TYPE = getAssetReportDefinition(AssetReportType.ALL_ASSETS_IN_EACH_ASSET_TYPE);
const RECOVERED = getAssetReportDefinition(AssetReportType.RECOVERED_ASSETS);

const COMPANY = '22222222-2222-4222-8222-222222222222';
const CATEGORY = '88888888-8888-4888-8888-888888888881';
const TYPE = '99999999-9999-4999-8999-999999999991';
const TODAY = '2026-12-18';
const required: Partial<AssetReportFiltersDTO> = { category_ids: CATEGORY, type_ids: TYPE };
const parse = (definition = ALL, dto: Partial<AssetReportFiltersDTO> = {}) =>
  parseAssetReportFilters(definition, { ...required, ...dto } as AssetReportFiltersDTO, TODAY);

describe('asset report definitions', () => {
  it('list the columns in Keka order', () => {
    expect(selectableColumns(ALL).map((c) => c.label)).toEqual([
      'Asset Id',
      'Asset Name',
      'Asset Description',
      'Asset Category',
      'Asset Type',
      'Purchased On',
      'Warranty expiry status',
      'Warranty expires on',
      'Asset Condition',
      'Asset Status',
      'Reason, if Not Available',
      'Acknowledgement Status',
      'Assigned To Employee Number',
      'Employee Name, if Assigned',
      'Employment status',
      'Employee Department, if Assigned',
      'Employee Sub Department, if Assigned',
      'Date of Asset Assignment',
      'Asset Location',
    ]);
    expect(selectableColumns(BY_TYPE)).toHaveLength(18);
    expect(selectableColumns(BY_TYPE).map((c) => c.key)).not.toContain('employment_status');
    expect(selectableColumns(RECOVERED).map((c) => c.label)).toEqual([
      'Asset Id',
      'Asset Name',
      'Asset Description',
      'Asset Location',
      'Asset Category',
      'Asset Type',
      'Assigned To',
      'Assigned Employee Department',
      'Assigned Employee Sub Department',
      'Assigned On',
      'Condition During Assignment',
      'Recovered By',
      'Recovered On',
      'Condition During Recovery',
      'Asset damage recovery mode',
      'Asset damage charge',
      'Asset damage comment',
      'Damage recovery status',
    ]);
  });

  it('offer Excel for the inventory reports, Excel and PDF for recoveries; recoveries are not schedulable', () => {
    expect(ALL.formats).toEqual(['xlsx']);
    expect(BY_TYPE.formats).toEqual(['xlsx']);
    expect(RECOVERED.formats).toEqual(['xlsx', 'pdf']);
    expect(RECOVERED.schedulable).toBe(false);
  });
});

describe('parseAssetReportFilters', () => {
  it('requires Asset Category and Asset Type for the inventory reports', () => {
    expect(() => parseAssetReportFilters(ALL, {} as AssetReportFiltersDTO, TODAY)).toThrow(
      'Please select Asset Category, Asset Type and click run to view the report.',
    );
    expect(() =>
      parseAssetReportFilters(BY_TYPE, { category_ids: CATEGORY } as AssetReportFiltersDTO, TODAY),
    ).toThrow('Please select Asset Type');
  });

  it('requires the recovered date range for Recovered Assets', () => {
    expect(() => parseAssetReportFilters(RECOVERED, {} as AssetReportFiltersDTO, TODAY)).toThrow(
      'Please select Asset Recovered On Date',
    );
    expect(() =>
      parseAssetReportFilters(
        RECOVERED,
        { recovered_from: '2026-12-16' } as AssetReportFiltersDTO,
        TODAY,
      ),
    ).toThrow(BadRequestException);
  });

  it('rejects filters the report does not have', () => {
    expect(() => parse(BY_TYPE, { employment_status: 'WORKING' })).toThrow(
      'does not support filter(s): employment_status',
    );
    expect(() =>
      parseAssetReportFilters(
        RECOVERED,
        {
          recovered_preset: AssetRecoveredPreset.LAST_7_DAYS,
          asset_status: 'AVAILABLE',
        } as AssetReportFiltersDTO,
        TODAY,
      ),
    ).toThrow('asset_status');
  });

  it('resolves Last N days as the days before today (Keka: 18 Dec -> 11-17 Dec)', () => {
    expect(recoveredPresetRange(AssetRecoveredPreset.LAST_7_DAYS, TODAY)).toEqual({
      from: '2026-12-11',
      to: '2026-12-17',
    });
    expect(recoveredPresetRange(AssetRecoveredPreset.LAST_30_DAYS, TODAY)?.from).toBe('2026-11-18');
    const parsed = parseAssetReportFilters(
      RECOVERED,
      { recovered_preset: AssetRecoveredPreset.LAST_14_DAYS } as AssetReportFiltersDTO,
      TODAY,
    );
    expect([parsed.recovered_from, parsed.recovered_to]).toEqual(['2026-12-04', '2026-12-17']);
  });

  it('resolves Next N days from today, and rejects a preset with explicit dates', () => {
    expect(warrantyPresetRange(AssetWarrantyExpiryPreset.NEXT_7_DAYS, TODAY)).toEqual({
      from: '2026-12-18',
      to: '2026-12-24',
    });
    expect(
      parse(ALL, { warranty_preset: AssetWarrantyExpiryPreset.NEXT_90_DAYS }).warranty_to,
    ).toBe('2027-03-17');
    expect(() =>
      parse(ALL, { warranty_preset: AssetWarrantyExpiryPreset.NEXT_7_DAYS, warranty_from: TODAY }),
    ).toThrow('not both');
    expect(
      parse(ALL, { warranty_preset: AssetWarrantyExpiryPreset.CUSTOM, warranty_from: '2027-01-01' })
        .warranty_from,
    ).toBe('2027-01-01');
  });

  it('validates column filters against the report columns', () => {
    expect(
      parse(ALL, { column_filters: { asset_id: ' 26-001 ', asset_name: '' } }).column_filters,
    ).toEqual([{ key: 'asset_id', text: '26-001' }]);
    expect(() => parse(ALL, { column_filters: { nope: 'x' } })).toThrow('Unknown column filter(s)');
    // Custom fields only where the report shows them.
    expect(() => parse(ALL, { column_filters: { cf_ram: '8' } })).toThrow('cf_ram');
    expect(parse(BY_TYPE, { column_filters: { cf_ram: '8' } }).column_filters).toEqual([
      { key: 'cf_ram', text: '8' },
    ]);
  });

  it('stores only the filters given', () => {
    expect(
      filtersForStorage({ ...required, search: '', column_filters: {} } as AssetReportFiltersDTO),
    ).toEqual(required);
  });
});

describe('buildAssetReportQuery', () => {
  it('scopes to the company, binds every filter and pages', () => {
    const filters = parse(ALL, {
      asset_status: 'AVAILABLE,ASSIGNED',
      location_ids: '12',
      employment_status: 'WORKING',
      warranty_status: 'ACTIVE',
      search: "50%_off'",
      column_filters: { asset_id: '26-001', purchased_on: 'Dec' },
    });
    const query = buildAssetReportQuery(ALL, COMPANY, filters, { limit: 10, offset: 20 });

    expect(query.rows.sql).toContain('a.company_id = $1::uuid');
    expect(query.rows.sql).toContain('ast.category_id = ANY($3::text[])');
    expect(query.rows.sql).toContain('ast.status_bucket = ANY(');
    expect(query.rows.sql).toContain('ast.employment_bucket = ANY(');
    expect(query.rows.sql).toContain('ILIKE');
    expect(query.rows.sql).toContain("to_char(ast.purchased_on, 'DD Mon YYYY')");
    expect(query.rows.sql).not.toContain('50%');
    expect(query.rows.sql).toMatch(/ORDER BY ast\.category_name/);
    expect(query.rows.params.slice(0, 2)).toEqual([COMPANY, expect.any(String)]);
    expect(query.rows.params).toContain("%50\\%\\_off'%");
    expect(query.rows.params).toContain('%26-001%');
    expect(query.rows.params.slice(-2)).toEqual([10, 20]);
    // The count query has no paging parameters.
    expect(query.count.params).toHaveLength(query.rows.params.length - 2);
    expect(query.count.sql).toContain('SELECT COUNT(*)::int AS total');
  });

  it('filters recoveries by recovered date and selects custom fields only for By Asset Type', () => {
    const recovered = parseAssetReportFilters(
      RECOVERED,
      { recovered_from: '2026-12-16', recovered_to: '2026-12-18' } as AssetReportFiltersDTO,
      TODAY,
    );
    const query = buildAssetReportQuery(RECOVERED, COMPANY, recovered);
    expect(query.rows.sql).toContain('FROM asset_recoveries r');
    expect(query.rows.sql).toContain('rec.recovered_on >= $2::date');
    expect(query.rows.sql).toContain('rec.recovered_on <= $3::date');
    expect(query.rows.params).toEqual([COMPANY, '2026-12-16', '2026-12-18']);
    expect(query.rows.sql).not.toContain('__custom_fields');
    expect(buildAssetReportQuery(BY_TYPE, COMPANY, parse(BY_TYPE)).rows.sql).toContain(
      'ast.custom_fields_json AS "__custom_fields"',
    );
  });

  it('filters custom fields by attribute name, and matches nothing for a field the types lack', () => {
    const custom = customColumns(BY_TYPE, [{ id: 'a1', name: 'RAM' }]);
    const filters = withCustomFilterNames(
      parse(BY_TYPE, { column_filters: { cf_ram: '16', cf_gone: 'x' } }),
      custom,
    );
    const query = buildAssetReportQuery(BY_TYPE, COMPANY, filters);
    expect(query.rows.sql).toContain('COALESCE(ast.custom_fields_json ->> $');
    expect(query.rows.params).toContain('RAM');
    expect(query.rows.sql).toContain('FALSE');
  });
});

describe('custom-field columns', () => {
  it('are keyed by attribute name, deduplicated, and suffixed when a heading clashes', () => {
    expect(
      customColumns(BY_TYPE, [
        { id: 'a1', name: 'Screen Size' },
        { id: 'a2', name: 'screen size' },
        { id: 'a3', name: 'Asset Name' },
        { id: 'a4', name: '  ' },
      ]),
    ).toEqual([
      { key: 'cf_screen_size', label: 'Screen Size', name: 'Screen Size' },
      { key: 'cf_asset_name', label: 'Asset Name (Custom)', name: 'Asset Name' },
    ]);
  });

  it('follow the standard columns unless chosen, and drop fields the types no longer have', () => {
    const custom = customColumns(BY_TYPE, [{ id: 'a1', name: 'RAM' }]);
    const keys = outputColumns(BY_TYPE, undefined, custom).map((c) => c.key);
    expect(keys.at(-1)).toBe('cf_ram');
    expect(keys).toHaveLength(19);
    expect(
      outputColumns(BY_TYPE, ['cf_ram', 'cf_gone', 'asset_id'], custom).map((c) => c.key),
    ).toEqual(['cf_ram', 'asset_id']);
    expect(resolveColumnKeys(BY_TYPE, ['cf_anything'])).toEqual(['cf_anything']);
    expect(() => resolveColumnKeys(ALL, ['cf_anything'])).toThrow('Unknown column(s)');
  });
});

describe('row shaping', () => {
  const raw = {
    asset_id: 'TEST-MON-26-001',
    asset_name: 'TEST Monitor 22 inch',
    asset_description: null,
    asset_category: 'TEST - Demo Equipment',
    asset_type: 'TEST - Monitor',
    purchased_on: null,
    warranty_expiry_status: 'Not Applicable',
    warranty_expires_on: null,
    asset_condition: 'Fair',
    asset_status: 'Available',
    reason_if_not_available: null,
    acknowledgement_status: 'Not Applicable',
    assigned_to_employee_number: null,
    employee_name_if_assigned: null,
    employee_user_id_if_assigned: null,
    employment_status: null,
    employee_department_if_assigned: null,
    employee_sub_department_if_assigned: null,
    date_of_asset_assignment: '2026-12-16',
    asset_location: 'Bahrain',
    __custom_fields: { RAM: ['8', '16'], Warranty: null },
  };

  it('JSON rows: normalised values, fallbacks and the user-id companion of the name', () => {
    const row = toJsonRow(ALL, raw, [
      'employee_name_if_assigned',
      'employee_department_if_assigned',
    ]);
    expect(row).toEqual({
      employee_name_if_assigned: '',
      employee_user_id_if_assigned: '',
      employee_department_if_assigned: 'Not Available',
    });
    expect(toJsonRow(ALL, raw).purchased_on).toBeNull();
  });

  it('file rows: labels, "16 Dec 2026" dates and custom fields', () => {
    const custom = customColumns(BY_TYPE, [
      { id: 'a1', name: 'RAM' },
      { id: 'a2', name: 'Warranty' },
    ]);
    const row = toFileRow(
      BY_TYPE,
      raw,
      ['asset_id', 'date_of_asset_assignment', 'cf_ram', 'cf_warranty'],
      custom,
    );
    expect(row).toEqual({
      'Asset Id': 'TEST-MON-26-001',
      'Date of Asset Assignment': '16 Dec 2026',
      RAM: '8, 16',
      Warranty: '',
    });
  });

  it('money: a number in JSON, the fallback in files when there is no charge', () => {
    const recovery = { asset_damage_charge: '1500.00' };
    expect(toJsonRow(RECOVERED, recovery, ['asset_damage_charge'])).toEqual({
      asset_damage_charge: 1500,
    });
    expect(toFileRow(RECOVERED, {}, ['asset_damage_charge'])).toEqual({
      'Asset damage charge': 'Not Available',
    });
  });
});
