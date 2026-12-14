import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginRequestDTO, LoginResponseDTO, LoginSuccessResponseDTO } from './dto/login.dto';
import { ErrorResponseDTO } from 'src/common/classes/pagination.dto';
import { Response } from 'express';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @ApiOperation({
    summary: 'Authenticate a user',
    description:
      'Authenticates a user by email or phone and password. The account must be active and have login enabled.',
  })
  @ApiResponse({ status: 200, description: 'Login successful', type: LoginSuccessResponseDTO })
  @ApiResponse({
    status: 401,
    description: 'Invalid credentials or account disabled',
    type: ErrorResponseDTO,
  })
  login(
    @Body() dto: LoginRequestDTO,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponseDTO> {
    res.locals.message = 'Login successfully';
    return this.authService.login(dto);
  }
}
