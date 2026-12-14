import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserEntity } from 'src/database/entities/user.entity';
import { DatabaseService } from 'src/database/database.service';
import { EntityCollection } from 'src/database/entity-mapping';
import { compareHash } from 'src/common/utility';
import { LoginRequestDTO, LoginResponseDTO } from './dto/login.dto';

@Injectable()
export class AuthService {
  private readonly collection: EntityCollection = 'UserEntity';
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly _dbService: DatabaseService,
    private readonly jwtService: JwtService,
  ) {}

  /**
   * Authenticate a user by email or phone + password and return a JWT with the user's basic profile.
   */
  async login(params: LoginRequestDTO): Promise<LoginResponseDTO> {
    const identifier = params.identifier.toLowerCase().trim();
    const isEmail = identifier.includes('@');

    this.logger.log(`Login attempt with identifier: ${identifier}`);

    const user = await this._dbService.findOne<UserEntity>(this.collection, {
      where: isEmail ? { email: identifier } : { phone: identifier },
      relations: { user_info: true, company: true },
    });

    if (!user || !user.password || !(await compareHash(params.password, user.password))) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    if (!user.isActive || !user.allow_login) {
      throw new UnauthorizedException('Account is inactive or login is disabled.');
    }

    this.logger.log(`User ${user.user_id} authenticated successfully.`);

    const jwt_token = this.jwtService.sign({
      user_id: user.user_id,
      user_type: user.type,
      company_id: user.company_id,
    });

    const first = user.user_info?.first_name ?? '';
    const last = user.user_info?.last_name ?? '';

    return {
      jwt_token,
      user: {
        name: `${first} ${last}`.trim(),
        email: user.email,
        company_id: user.company_id,
        company_name: user.company?.company_name ?? '',
      },
    };
  }
}
