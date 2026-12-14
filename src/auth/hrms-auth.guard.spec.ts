import { createHmac } from 'node:crypto';
import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { HrmsAuthGuard, hasPermission } from './hrms-auth.guard.js';
import { IS_PUBLIC_KEY, REQUIRED_PERMISSIONS_KEY } from './auth.decorators.js';
import { InvalidTokenError, verifyHs256 } from './jwt.util.js';
import { MODULE_NAME } from '../common/enum/index.js';

const SECRET = 'test-secret';

function sign(payload: object, secret = SECRET, alg = 'HS256'): string {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${enc({ alg, typ: 'JWT' })}.${enc(payload)}`;
  return `${head}.${createHmac('sha256', secret).update(head).digest('base64url')}`;
}

const now = Math.floor(Date.now() / 1000);
const role = (permissions: object, extra: object = {}) => ({
  status: 'active',
  company_id: 'c1',
  permissions,
  ...extra,
});

describe('verifyHs256', () => {
  it('returns the payload for a valid token', () => {
    expect(verifyHs256(sign({ user_id: 'u1', exp: now + 60 }), SECRET).user_id).toBe('u1');
  });

  it.each([
    ['wrong secret', sign({ user_id: 'u1' }, 'other')],
    ['expired', sign({ user_id: 'u1', exp: now - 1 })],
    ['alg none', sign({ user_id: 'u1' }, SECRET, 'none')],
    ['malformed', 'abc.def'],
  ])('rejects a %s token', (_label, token) => {
    expect(() => verifyHs256(token, SECRET)).toThrow(InvalidTokenError);
  });
});

describe('hasPermission', () => {
  const perm = { module: MODULE_NAME.CORE_HR, action: 'EXPORT' };

  it('grants via an active role in the same company', () => {
    const user = { company_id: 'c1', userRoles: [{ role: role({ CORE_HR: { EXPORT: true } }) }] };
    expect(hasPermission(user as never, perm)).toBe(true);
  });

  it.each([
    ['inactive role', { status: 'inactive' }],
    ['other company', { company_id: 'c2' }],
    ['deleted role', { deleted_at: new Date() }],
  ])('ignores an %s', (_label, extra) => {
    const user = {
      company_id: 'c1',
      userRoles: [{ role: role({ CORE_HR: { EXPORT: true } }, extra) }],
    };
    expect(hasPermission(user as never, perm)).toBe(false);
  });
});

describe('HrmsAuthGuard', () => {
  const user = {
    user_id: 'u1',
    company_id: 'c1',
    userRoles: [{ role: role({ CORE_HR: { READ: true } }) }],
  };

  async function setup(opts: {
    token?: string;
    isPublic?: boolean;
    required?: object[];
    sessionToken?: string;
  }) {
    process.env.JWT_SECRET = SECRET;
    const token = opts.token ?? sign({ user_id: 'u1', iat: now, exp: now + 60 });
    const session = {
      user_id: 'u1',
      access_token_hash: await bcrypt.hash(opts.sessionToken ?? token, 4),
      access_token_issued_at: new Date(now * 1000),
    };
    const reflector = new Reflector();
    vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
      if (key === IS_PUBLIC_KEY) return opts.isPublic ?? false;
      if (key === REQUIRED_PERMISSIONS_KEY) return opts.required ?? [];
      return undefined;
    });
    const dataSource = {
      getRepository: (entity: { name: string }) => ({
        findOne: vi.fn().mockResolvedValue(entity.name === 'SessionEntity' ? session : user),
      }),
    };
    const request: Record<string, unknown> = { headers: { authorization: `Bearer ${token}` } };
    const context = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { guard: new HrmsAuthGuard(reflector, dataSource as never), context, request };
  }

  it('lets public routes through without a token', async () => {
    const { guard, context } = await setup({ isPublic: true, token: 'garbage' });
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('authenticates a valid token and attaches the user', async () => {
    const { guard, context, request } = await setup({
      required: [{ module: 'CORE_HR', action: 'READ' }],
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBe(user);
  });

  it('rejects a refresh token', async () => {
    const { guard, context } = await setup({
      token: sign({ user_id: 'u1', token_type: 'refresh' }),
    });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a token that is no longer the active session token', async () => {
    const { guard, context } = await setup({ sessionToken: 'newer-token' });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('returns 403 when a required permission is missing', async () => {
    const { guard, context } = await setup({ required: [{ module: 'CORE_HR', action: 'EXPORT' }] });
    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });
});
