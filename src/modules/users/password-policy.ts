import { BadRequestException } from '@nestjs/common';

export const PASSWORD_MIN_LENGTH = 8;
export const BCRYPT_MAX_PASSWORD_BYTES = 72;
export const PASSWORD_LETTER_AND_DIGIT_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).+$/;

export function assertPasswordPolicy(password: string): void {
  if (
    password.length < PASSWORD_MIN_LENGTH ||
    !PASSWORD_LETTER_AND_DIGIT_PATTERN.test(password)
  ) {
    throw new BadRequestException(
      'Password must be at least 8 characters and contain a letter and a number',
    );
  }

  if (Buffer.byteLength(password, 'utf8') > BCRYPT_MAX_PASSWORD_BYTES) {
    throw new BadRequestException('Password must be at most 72 UTF-8 bytes');
  }
}
