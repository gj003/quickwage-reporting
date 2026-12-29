import { ForbiddenException } from '@nestjs/common';
import { MODULE_NAME } from '../../common/enum/index.js';

/**
 * Until dedicated report permissions exist, employee reports reuse the
 * existing Core HR export permission (held by HR Manager and Admin roles).
 */
export const EMPLOYEE_REPORT_PERMISSION = {
  module: MODULE_NAME.CORE_HR,
  action: 'EXPORT',
} as const;

/**
 * Which employees a user may see in Core HR employee reports.
 *
 * The permission says *whether* a user can run a report; the role that grants
 * it says *whose rows* they see (Keka assessment, "Scope" rule):
 * - reporting manager / L2 manager roles: their reporting tree
 * - department head: departments they head
 * - business unit head: business units they head
 * - any other role (HR, admin, custom): the whole company
 * When several roles grant access, the widest scope wins.
 */
export interface EmployeeReportScope {
  companyWide: boolean;
  reportingTree: boolean;
  headedDepartments: boolean;
  headedBusinessUnits: boolean;
}

export interface ScopeRole {
  role_code?: string | null;
  name?: string | null;
  deleted_at?: Date | null;
  status?: string;
  company_id?: string;
  permissions?: Record<string, Record<string, boolean> | undefined>;
}

export interface ScopeUser {
  company_id?: string;
  roles?: ScopeRole[];
  userRoles?: { role?: ScopeRole | null }[];
}

const REPORTING_TREE_ROLES = new Set(['REPORTING_MANAGER', 'L2_MANAGER']);
const DEPARTMENT_HEAD_ROLE = 'DEPARTMENT_HEAD';
const BUSINESS_UNIT_HEAD_ROLE = 'BUSINESS_UNIT_HEAD';

export const normalizeRoleCode = (role: ScopeRole): string =>
  (role.role_code || role.name || '').toUpperCase().replace(/\s+|\//g, '_');

/** Active roles of the user's own company, read the way HRMS's PermissionGuard reads them. */
export function activeRoles(user: ScopeUser): ScopeRole[] {
  const roles = [
    ...(Array.isArray(user.roles) ? user.roles : []),
    ...(Array.isArray(user.userRoles) ? user.userRoles.map((ur) => ur?.role) : []),
  ].filter((role): role is ScopeRole => Boolean(role));

  return roles.filter(
    (role) =>
      !role.deleted_at &&
      (role.status === undefined || role.status === 'active') &&
      (role.company_id === undefined || role.company_id === user.company_id),
  );
}

export function resolveEmployeeReportScope(
  user: ScopeUser,
  module: string,
  action: string,
): EmployeeReportScope {
  const scope: EmployeeReportScope = {
    companyWide: false,
    reportingTree: false,
    headedDepartments: false,
    headedBusinessUnits: false,
  };

  for (const role of activeRoles(user)) {
    if (!role.permissions?.[module]?.[action]) continue;
    const code = normalizeRoleCode(role);
    if (REPORTING_TREE_ROLES.has(code)) scope.reportingTree = true;
    else if (code === DEPARTMENT_HEAD_ROLE) scope.headedDepartments = true;
    else if (code === BUSINESS_UNIT_HEAD_ROLE) scope.headedBusinessUnits = true;
    else scope.companyWide = true;
  }

  return scope;
}

export const hasAnyScope = (scope: EmployeeReportScope): boolean =>
  scope.companyWide || scope.reportingTree || scope.headedDepartments || scope.headedBusinessUnits;

/** Which employees the viewer may see, from the role that grants the report permission; 403 if none. */
export function viewerScope(user: ScopeUser): EmployeeReportScope {
  const scope = resolveEmployeeReportScope(
    user,
    EMPLOYEE_REPORT_PERMISSION.module,
    EMPLOYEE_REPORT_PERMISSION.action,
  );
  if (!hasAnyScope(scope))
    throw new ForbiddenException('You do not have permission to access this report.');
  return scope;
}
