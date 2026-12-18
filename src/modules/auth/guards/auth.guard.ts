import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { isObjectIdString } from '../../../database/is-object-id-string';
import { UsersService } from '../../users/users.service';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { Reflector } from '@nestjs/core';

interface JwtPayload {
  userId?: unknown;
  tokenVersion?: unknown;
}

async function authenticate(
  request: Request,
  jwtService: JwtService,
  usersService: UsersService,
  optional: boolean,
): Promise<boolean> {
  const authorization = request.headers.authorization;
  if (!authorization) {
    if (optional) return true;
    throw new UnauthorizedException('Token not provided');
  }

  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization.trim());
  if (!match) throw new UnauthorizedException('Invalid token');

  let payload: JwtPayload;
  try {
    payload = await jwtService.verifyAsync<JwtPayload>(match[1]);
  } catch {
    throw new UnauthorizedException('Invalid token');
  }

  const userId = payload.userId;
  const tokenVersion = payload.tokenVersion ?? 0;
  if (
    !isObjectIdString(userId) ||
    typeof tokenVersion !== 'number' ||
    !Number.isInteger(tokenVersion) ||
    tokenVersion < 0
  ) {
    throw new UnauthorizedException('Invalid token');
  }

  // Keep database errors distinct from invalid credentials: an unavailable
  // user store must not silently turn into a successful or anonymous request.
  if (!(await usersService.acceptsAccessToken(userId, tokenVersion))) {
    throw new UnauthorizedException('Invalid token');
  }

  request.userId = userId;
  return true;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    return authenticate(request, this.jwtService, this.usersService, false);
  }
}

@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    return authenticate(request, this.jwtService, this.usersService, true);
  }
}
