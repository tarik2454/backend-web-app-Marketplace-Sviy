import { requireRequestUserId } from './request-user-id';
import { Body, Controller, Get, Post, Request as NestRequest } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { Public } from '../../common/decorators/public.decorator';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  register(@Body() registerData: CreateUserDto) {
    return this.authService.register(registerData);
  }

  @Public()
  @Post('login')
  login(@Body() loginData: LoginDto) {
    return this.authService.login(loginData);
  }

  @Public()
  @Post('refresh')
  refreshToken(@Body() dto: RefreshTokenDto) {
    return this.authService.refreshToken(dto.refresh ?? dto.refreshToken ?? '');
  }

  @ApiBearerAuth()
  @Get('me')
  getCurrentUser(@NestRequest() request: Request) {
    return this.authService.getCurrentUser(requireRequestUserId(request));
  }

  @ApiBearerAuth()
  @Post('logout')
  logout(@NestRequest() request: Request) {
    return this.authService.logout(requireRequestUserId(request));
  }
}
