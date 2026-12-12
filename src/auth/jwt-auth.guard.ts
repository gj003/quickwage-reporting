import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { DatabaseService } from 'src/database/database.service';
import { EntityCollection } from 'src/database/entity-mapping';
import { UserEntity } from 'src/database/entities/user.entity';

export interface JwtPayload {
  user_id: string;
  user_type: string;
  company_id: string;
  iat?: number;
  exp?: number;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly collection: EntityCollection = 'UserEntity';
  private readonly logger = new Logger(JwtAuthGuard.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly _dbService: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: UserEntity }>();
    const token = this.extractToken(request);

    if (!token) {
      throw new UnauthorizedException('Missing authentication token.');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token);
    } catch (err) {
      this.logger.warn(`JWT verification failed: ${(err as Error).message}`);
      throw new UnauthorizedException('Invalid or expired token.');
    }

    if (!payload?.user_id) {
      throw new UnauthorizedException('Malformed token payload.');
    }

    const user = await this._dbService.findOne<UserEntity>(this.collection, {
      where: { user_id: payload.user_id },
      relations: { user_info: true, company: true },
    });

    if (!user) {
      throw new UnauthorizedException('User no longer exists.');
    }

    if (!user.isActive || !user.allow_login) {
      throw new UnauthorizedException('Account is inactive or login is disabled.');
    }

    request.user = user;
    return true;
  }

  private extractToken(request: Request): string | null {
    const header = request.headers['authorization'];
    if (!header || typeof header !== 'string') return null;
    const [scheme, token] = header.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
    return token.trim();
  }
}
