import {
  IsString,
  IsEmail,
  IsNotEmpty,
  MinLength,
  IsOptional,
  MaxLength,
  Matches,
} from 'class-validator';
import {
  PASSWORD_LETTER_AND_DIGIT_PATTERN,
  PASSWORD_MIN_LENGTH,
} from '../password-policy';

export class CreateUserDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Name must be at least 2 characters' })
  full_name?: string;

  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Name must be at least 2 characters' })
  name?: string;

  @IsNotEmpty({ message: 'Email is required' })
  @IsEmail({}, { message: 'Invalid email format' })
  email!: string;

  @IsNotEmpty({ message: 'Password is required' })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: 'Password must be at least 8 characters',
  })
  @MaxLength(72)
  @Matches(PASSWORD_LETTER_AND_DIGIT_PATTERN, {
    message: 'Password must contain a letter and a number',
  })
  password!: string;

  @IsOptional()
  @IsString()
  phone?: string;
}
