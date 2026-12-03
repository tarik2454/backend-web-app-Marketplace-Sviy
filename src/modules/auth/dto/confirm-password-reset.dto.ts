import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  PASSWORD_LETTER_AND_DIGIT_PATTERN,
  PASSWORD_MIN_LENGTH,
} from '../../users/password-policy';

export class ConfirmPasswordResetDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Matches(/^\d{8}$/)
  code!: string;

  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(72)
  @Matches(PASSWORD_LETTER_AND_DIGIT_PATTERN, {
    message: 'Password must contain a letter and a number',
  })
  password!: string;
}
