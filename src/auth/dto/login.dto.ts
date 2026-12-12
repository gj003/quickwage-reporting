import { faker } from '@faker-js/faker';
import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MinLength } from 'class-validator';
import { SuccessResponseDTO } from 'src/common/classes/pagination.dto';

export class LoginRequestDTO {
  @ApiProperty({
    description: 'Registered email address or phone number of the user',
    example: 'gaurav@quickwage.in',

    // faker.helpers.arrayElement([
    //   faker.internet.email().toLowerCase(),
    //   faker.string.numeric(10),
    // ]),
  })
  @IsString()
  @IsNotEmpty()
  identifier: string;

  @ApiProperty({
    description: 'Plain-text password for the account',
    example: 'development', //faker.internet.password({ length: 10 }),
  })
  @IsString()
  @MinLength(6)
  password: string;
}

export class LoginUserDTO {
  @ApiProperty({
    description: 'Full name of the authenticated user',
    example: faker.person.fullName(),
  })
  name: string;

  @ApiProperty({
    description: 'Email address of the authenticated user',
    example: faker.internet.email().toLowerCase(),
  })
  email: string;

  @ApiProperty({
    description: 'Identifier of the company the user belongs to',
    example: faker.string.uuid(),
  })
  company_id: string;

  @ApiProperty({
    description: 'Name of the company the user belongs to',
    example: faker.company.name(),
  })
  company_name: string;
}

export class LoginResponseDTO {
  @ApiProperty({
    description: 'Signed JWT access token to authorize subsequent API requests',
    example: faker.internet.jwt(),
  })
  jwt_token: string;

  @ApiProperty({
    description: 'Basic profile information of the authenticated user',
    type: LoginUserDTO,
  })
  user: LoginUserDTO;
}

export class LoginSuccessResponseDTO extends SuccessResponseDTO {
  @ApiProperty({
    description: 'Login payload containing the JWT token and the authenticated user profile',
    type: LoginResponseDTO,
  })
  declare response: LoginResponseDTO;

  @ApiProperty({
    description: 'Human readable confirmation of the successful login',
    example: 'Login successfully',
  })
  declare message: string;
}
