import { SetMetadata } from '@nestjs/common';
import type { MODULE_NAME } from '../common/enum/index.js';

export const REQUIRED_PERMISSIONS_KEY = 'reporting_required_permissions';

/** A module/action pair as stored in `roles.permissions` in the HRMS DB. */
export interface RequiredPermission {
  module: MODULE_NAME;
  action: string;
}

/** Require ALL listed permissions (unlike HRMS's any-of @HasPermission). */
export const RequirePermissions = (...permissions: RequiredPermission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);
