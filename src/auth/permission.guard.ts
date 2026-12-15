import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';
import { UserEntity } from '../database/entities/user.entity.js';
import { REQUIRED_PERMISSIONS_KEY, type RequiredPermission } from './auth.decorators.js';

type RoleLike = {
  deleted_at?: Date | null;
  status?: string;
  company_id?: string;
  permissions?: Record<string, Record<string, boolean> | undefined>;
};

export type AuthenticatedRequest = Request & { user?: UserEntity };

/** Same role filtering as HRMS PermissionGuard / userHasPermission. */
export function hasPermission(user: UserEntity, { module, action }: RequiredPermission): boolean {
  const holder = user as unknown as {
    userRoles?: { role?: RoleLike | null }[];
    company_id?: string;
  };
  const roles = (Array.isArray(holder.userRoles) ? holder.userRoles : [])
    .map((ur) => ur?.role)
    .filter((role): role is RoleLike => Boolean(role));

  return roles.some((role) => {
    if (role.deleted_at) return false;
    if (role.status !== undefined && role.status !== 'active') return false;
    if (role.company_id !== undefined && role.company_id !== holder.company_id) return false;
    return Boolean(role.permissions?.[module]?.[action]);
  });
}

/**
 * Checks @RequirePermissions against the user's HRMS roles. Use after
 * JwtAuthGuard: `@UseGuards(JwtAuthGuard, PermissionGuard)`. Replaces
 * `request.user` with a copy that has `userRoles` loaded.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required =
      this.reflector.getAllAndOverride<RequiredPermission[] | undefined>(REQUIRED_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.user?.user_id;
    if (!userId) throw new ForbiddenException('You do not have permission to access this report.');

    const withRoles = await this.dataSource.getRepository(UserEntity).findOne({
      where: { user_id: userId },
      relations: { userRoles: { role: true } },
    });
    if (!withRoles)
      throw new ForbiddenException('You do not have permission to access this report.');

    request.user = Object.assign(Object.create(Object.getPrototypeOf(request.user)), request.user, {
      userRoles: withRoles.userRoles,
    }) as UserEntity;

    if (!required.every((permission) => hasPermission(request.user!, permission))) {
      throw new ForbiddenException('You do not have permission to access this report.');
    }
    return true;
  }
}
