import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

export function requireRequestUserId(request: Request): string {
  if (!request.userId) {
    throw new UnauthorizedException('Користувач не автентифікований.');
  }
  return request.userId;
}
