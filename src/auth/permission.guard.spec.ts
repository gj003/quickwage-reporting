import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { MODULE_NAME } from '../common/enum/index.js';
import { PermissionGuard, hasPermission } from './permission.guard.js';

const EXPORT = { module: MODULE_NAME.CORE_HR, action: 'EXPORT' };
const role = (overrides: Record<string, unknown> = {}) => ({
  status: 'active',
  company_id: 'c1',
  permissions: { CORE_HR: { EXPORT: true } },
  ...overrides,
});
const userWith = (...roles: unknown[]) => ({
  user_id: 'u1',
  company_id: 'c1',
  userRoles: roles.map((r) => ({ role: r })),
});

describe('hasPermission', () => {
  it('grants via an active role in the same company', () => {
    expect(hasPermission(userWith(role()) as never, EXPORT)).toBe(true);
  });

  it.each([
    ['deleted', { deleted_at: new Date() }],
    ['inactive', { status: 'inactive' }],
    ['other company', { company_id: 'c2' }],
    ['missing action', { permissions: { CORE_HR: { VIEW: true } } }],
  ])('ignores a %s role', (_label, overrides) => {
    expect(hasPermission(userWith(role(overrides)) as never, EXPORT)).toBe(false);
  });

  it('denies a user with no roles', () => {
    expect(hasPermission({ company_id: 'c1' } as never, EXPORT)).toBe(false);
  });
});

describe('PermissionGuard', () => {
  const makeGuard = (dbUser: unknown) => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue([EXPORT]),
    } as unknown as Reflector;
    const findOne = vi.fn().mockResolvedValue(dbUser);
    const dataSource = { getRepository: () => ({ findOne }) } as unknown as DataSource;
    return new PermissionGuard(reflector, dataSource);
  };
  const contextFor = (request: Record<string, unknown>) =>
    ({
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;

  it('allows and attaches roles when the user holds the permission', async () => {
    const request: Record<string, unknown> = { user: { user_id: 'u1', company_id: 'c1' } };
    await expect(makeGuard(userWith(role())).canActivate(contextFor(request))).resolves.toBe(true);
    expect((request.user as { userRoles: unknown[] }).userRoles).toHaveLength(1);
  });

  it('rejects a user without the permission', async () => {
    const request = { user: { user_id: 'u1', company_id: 'c1' } };
    await expect(
      makeGuard(userWith(role({ permissions: {} }))).canActivate(contextFor(request)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects when no authenticated user is on the request', async () => {
    await expect(makeGuard(null).canActivate(contextFor({}))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
