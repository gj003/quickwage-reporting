import { SetMetadata } from '@nestjs/common';
import type { MODULE_NAME } from '../common/enum/index.js';

export const IS_PUBLIC_KEY = 'reporting_is_public';
export const REQUIRED_PERMISSIONS_KEY = 'reporting_required_permissions';

/** A module/action pair as stored in `roles.permissions` in the HRMS DB. */
export interface RequiredPermission {
  module: MODULE_NAME;
  action: string;
}

/** Skip authentication for this route. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Require ALL listed permissions (unlike HRMS's any-of @HasPermission). */
export const RequirePermissions = (...permissions: RequiredPermission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);
