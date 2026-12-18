import { requireRequestUserId } from './request-user-id';
import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Put,
  Request as NestRequest,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { UpdateUserDto } from '../users/dto/update-user.dto';
import { AuthService } from './auth.service';
import { GoogleAuthService } from './google-auth.service';

import { ConfirmPasswordResetDto } from './dto/confirm-password-reset.dto';
import { LoginDto } from './dto/login.dto';
import { LogoutDto } from './dto/logout.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RequestPasswordResetDto } from './dto/request-password-reset.dto';
import { SetPasswordDto } from './dto/set-password.dto';
import { GoogleAuthCompleteDto } from './dto/google-auth-complete.dto';
import { GoogleLinkStartDto } from './dto/google-link-start.dto';
import { Public } from './public.decorator';

@Controller('account/user')
export class AccountUserController {
  constructor(
    private readonly authService: AuthService,
    private readonly googleAuthService: GoogleAuthService,
  ) {}

  @Public()
  @Post('google/start')
  startGoogleLogin() {
    return this.googleAuthService.startLogin();
  }

  @ApiBearerAuth()
  @Post('google/link/start')
  startGoogleLink(
    @NestRequest() request: Request,
    @Body() dto: GoogleLinkStartDto,
  ) {
    return this.googleAuthService.startLink(
      requireRequestUserId(request),
      dto.password,
    );
  }

  @Public()
  @Post('google/complete')
  completeGoogleAuth(@Body() dto: GoogleAuthCompleteDto) {
    return this.googleAuthService.complete(dto);
  }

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

  @Public()
  @Post('logout')
  logoutRefreshToken(@Body() dto?: LogoutDto) {
    return this.authService.logoutRefreshToken(dto?.refresh);
  }

  @Public()
  @Post('reset_password')
  requestPasswordReset(@Body() dto: RequestPasswordResetDto) {
    return this.authService.requestPasswordReset(dto.email);
  }

  @Public()
  @Post('reset_password_confirm')
  confirmPasswordReset(@Body() dto: ConfirmPasswordResetDto) {
    return this.authService.confirmPasswordReset(dto);
  }

  @ApiBearerAuth()
  @Get('retrieve_me')
  getCurrentUser(@NestRequest() request: Request) {
    return this.authService.getCurrentUser(requireRequestUserId(request));
  }

  @ApiBearerAuth()
  @Patch('update_me')
  updateCurrentUser(
    @NestRequest() request: Request,
    @Body() updateData: UpdateUserDto,
  ) {
    return this.authService.updateCurrentUser(
      requireRequestUserId(request),
      updateData,
    );
  }

  @ApiBearerAuth()
  @Put('set_password_me')
  changePassword(@NestRequest() request: Request, @Body() dto: SetPasswordDto) {
    return this.authService.changePassword(
      requireRequestUserId(request),
      dto.password,
      dto.new_password,
    );
  }

  @ApiBearerAuth()
  @Post('disable_me')
  disableCurrentUser(@NestRequest() request: Request) {
    return this.authService.disableCurrentUser(requireRequestUserId(request));
  }
}
