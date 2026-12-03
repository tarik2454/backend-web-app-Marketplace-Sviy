import { InternalServerErrorException } from '@nestjs/common';

export function readPositiveNumericId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new InternalServerErrorException(
      'A persisted catalog record has an invalid numeric ID.',
    );
  }
  return value;
}
