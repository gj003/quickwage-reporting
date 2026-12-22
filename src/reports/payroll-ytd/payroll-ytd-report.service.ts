import { Injectable } from '@nestjs/common';
import type { PayrollRunReportDefinition } from '../payroll-run/dto/payroll-run-report-definition.dto';
import { PayrollRunReportService } from '../payroll-run/payroll-run-report.service';
import {
  PAYROLL_YTD_REPORT_PERMISSION,
  REPORT_MODULE_PAYROLL_YTD,
} from './dto/payroll-ytd-report.dto';
import { PAYROLL_YTD_REPORT_DEFINITIONS } from './payroll-ytd-report.definitions';

/**
 * YTD reports: the payroll run report engine (finalized payroll, month
 * ranges, company components, downloads, views and schedules) with the five
 * YTD definitions, under their own module code and path.
 */
@Injectable()
export class PayrollYtdReportService extends PayrollRunReportService {
  override readonly module = REPORT_MODULE_PAYROLL_YTD;
  override readonly basePath = 'reports/payroll-ytd';
  override readonly permission = PAYROLL_YTD_REPORT_PERMISSION;

  protected override get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return PAYROLL_YTD_REPORT_DEFINITIONS;
  }

  protected override get unavailableReports() {
    return new Map();
  }
}
