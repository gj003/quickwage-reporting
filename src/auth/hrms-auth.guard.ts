import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';
import { SessionEntity } from '../database/entities/session.entity.js';
import { UserEntity } from '../database/entities/user.entity.js';
import {
  IS_PUBLIC_KEY,
  REQUIRED_PERMISSIONS_KEY,
  type RequiredPermission,
} from './auth.decorators.js';
import { InvalidTokenError, verifyHs256 } from './jwt.util.js';

type RoleLike = {
  deleted_at?: Date | null;
  status?: string;
  company_id?: string;
  permissions?: Record<string, Record<string, boolean> | undefined>;
};

export type AuthenticatedRequest = Request & { user?: UserEntity };

const UNAUTHORIZED = 'Unauthorized.';

/**
 * Authenticates requests with the HRMS access token, using the same rules as
 * HRMS's JwtStrategy: valid HS256 signature, not a refresh/preboarding token,
 * and matching the session's currently active access token (so logout and
 * re-login revoke it). Then checks @RequirePermissions against the user's roles.
 */
@Injectable()
export class HrmsAuthGuard implements CanActivate {
  private readonly logger = new Logger(HrmsAuthGuard.name);
  private readonly secret: string;

  constructor(
    private readonly reflector: Reflector,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET is not defined in env');
    this.secret = secret;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = await this.authenticate(request);
    request.user = user;

    const required =
      this.reflector.getAllAndOverride<RequiredPermission[]>(REQUIRED_PERMISSIONS_KEY, targets) ??
      [];
    const missing = required.filter((p) => !hasPermission(user, p));
    if (missing.length > 0)
      throw new ForbiddenException('You do not have permission to access this report.');
    return true;
  }

  private async authenticate(request: Request): Promise<UserEntity> {
    const token = extractBearer(request);
    if (!token) throw new UnauthorizedException(UNAUTHORIZED);

    let payload;
    try {
      payload = verifyHs256(token, this.secret);
    } catch (error) {
      if (error instanceof InvalidTokenError) throw new UnauthorizedException(error.message);
      throw error;
    }
    if (
      !payload.user_id ||
      payload.token_type === 'refresh' ||
      payload.aud === 'preboarding-portal'
    ) {
      throw new UnauthorizedException('A staff access token is required.');
    }

    await this.ensureSessionActive(payload.user_id, token, payload.iat);

    const user = await this.dataSource.getRepository(UserEntity).findOne({
      where: { user_id: payload.user_id },
      relations: { userRoles: { role: true } },
    });
    if (!user) throw new UnauthorizedException(UNAUTHORIZED);
    return user;
  }

  private async ensureSessionActive(
    userId: string,
    token: string,
    issuedAt?: number,
  ): Promise<void> {
    const session = await this.dataSource
      .getRepository(SessionEntity)
      .findOne({ where: { user_id: userId } });
    if (!session?.access_token_hash) throw new UnauthorizedException('Token expired.');

    const matches = await bcrypt.compare(token, session.access_token_hash);
    if (!matches) throw new UnauthorizedException('Token expired.');

    if (issuedAt && session.access_token_issued_at) {
      const storedIssuedAt = Math.floor(new Date(session.access_token_issued_at).getTime() / 1000);
      if (storedIssuedAt !== issuedAt) {
        this.logger.debug(`Stale token for user ${userId}`);
        throw new UnauthorizedException('Token expired.');
      }
    }
  }
}

function extractBearer(request: Request): string | undefined {
  const header = request.headers.authorization;
  if (!header) return undefined;
  const [scheme, value] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && value ? value : undefined;
}

/** Same role filtering as HRMS PermissionGuard / userHasPermission. */
export function hasPermission(user: UserEntity, { module, action }: RequiredPermission): boolean {
  const holder = user as unknown as {
    roles?: RoleLike[];
    userRoles?: { role?: RoleLike }[];
    company_id?: string;
  };
  const roles: RoleLike[] = [
    ...(Array.isArray(holder.roles) ? holder.roles : []),
    ...(Array.isArray(holder.userRoles) ? holder.userRoles.map((ur) => ur?.role) : []),
  ].filter((role): role is RoleLike => Boolean(role));

  return roles.some((role) => {
    if (role.deleted_at) return false;
    if (role.status !== undefined && role.status !== 'active') return false;
    if (role.company_id !== undefined && role.company_id !== holder.company_id) return false;
    return Boolean(role.permissions?.[module]?.[action]);
  });
}
