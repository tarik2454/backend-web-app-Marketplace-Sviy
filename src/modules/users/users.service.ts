import { isDuplicateKeyError } from '../../database/is-duplicate-key-error';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { User } from './schemas/user.schema';
import { assertPasswordPolicy } from './password-policy';

export type SafeUser = {
  _id: string;
  name: string;
  full_name: string;
  email: string;
  phone?: string;
  address?: { city?: string; street?: string; number?: string };
  role: string;
  googleLinked: boolean;
};

const ADDRESS_FIELDS = ['city', 'street', 'number'] as const;
type AddressField = (typeof ADDRESS_FIELDS)[number];

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
  ) {}

  private hasObjectIdShape(id: string): boolean {
    return /^[a-f\d]{24}$/i.test(id);
  }

  private buildSafeUser(user: User): SafeUser {
    const id =
      user._id instanceof Types.ObjectId
        ? user._id.toString()
        : String(user._id);
    const fullName = user.full_name?.trim() || user.name;

    return {
      _id: id,
      name: fullName,
      full_name: fullName,
      email: user.email,
      ...(user.phone ? { phone: user.phone } : {}),
      ...(user.address ? { address: { ...user.address } } : {}),
      role: user.role,
      googleLinked: Boolean(user.auth0Subject),
    };
  }

  private normalizeAddress(value: Record<string, unknown>): {
    city?: string;
    street?: string;
    number?: string;
  } {
    if (
      Object.keys(value).some(
        (key) => !ADDRESS_FIELDS.includes(key as AddressField),
      )
    ) {
      throw new BadRequestException('Address contains unsupported fields');
    }

    const address: { city?: string; street?: string; number?: string } = {};
    for (const field of ADDRESS_FIELDS) {
      const fieldValue = value[field];
      if (fieldValue === undefined) continue;
      if (typeof fieldValue !== 'string' || fieldValue.length > 120) {
        throw new BadRequestException(
          'Address fields must be strings of at most 120 characters',
        );
      }
      address[field] = fieldValue.trim();
    }
    return address;
  }

  async create(createUserData: CreateUserDto): Promise<SafeUser> {
    const fullName = (
      createUserData.full_name ??
      createUserData.name ??
      ''
    ).trim();
    if (fullName.length < 2) {
      throw new BadRequestException('Name must be at least 2 characters');
    }

    const email = createUserData.email.trim().toLowerCase();
    assertPasswordPolicy(createUserData.password);
    const existing = await this.userModel
      .findOne({ email })
      .select('_id')
      .exec();
    if (existing) throw new ConflictException('Email already in use');

    const user = new this.userModel({
      name: fullName,
      full_name: fullName,
      email,
      phone: createUserData.phone?.trim(),
      password: await bcrypt.hash(createUserData.password, 12),
      role: 'user',
      isActive: true,
      tokenVersion: 0,
    });

    try {
      return this.buildSafeUser(await user.save());
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('Email already in use');
      }
      throw error;
    }
  }

  async findAll(): Promise<SafeUser[]> {
    const users = await this.userModel
      .find()
      .select('+auth0Subject')
      .exec();
    return users.map((user) => this.buildSafeUser(user));
  }

  async findOne(id: string): Promise<SafeUser> {
    if (!this.hasObjectIdShape(id))
      throw new NotFoundException('User not found');
    const user = await this.userModel
      .findById(id)
      .select('+auth0Subject')
      .exec();
    if (!user) throw new NotFoundException('User not found');
    return this.buildSafeUser(user);
  }

  async update(id: string, updateUserData: UpdateUserDto): Promise<SafeUser> {
    if (!this.hasObjectIdShape(id))
      throw new NotFoundException('User not found');
    const currentUser = await this.userModel.findById(id).exec();
    if (!currentUser) throw new NotFoundException('User not found');

    const requestedEmail = updateUserData.email?.trim().toLowerCase();
    if (requestedEmail && requestedEmail !== currentUser.email.toLowerCase()) {
      throw new BadRequestException(
        'Email changes require a separate verification flow',
      );
    }

    const requestedName = updateUserData.full_name ?? updateUserData.name;
    const changes: Record<string, unknown> = {};
    if (requestedName !== undefined) {
      const fullName = requestedName.trim();
      if (fullName.length < 2) {
        throw new BadRequestException('Name must be at least 2 characters');
      }
      changes.name = fullName;
      changes.full_name = fullName;
    }
    if (updateUserData.phone !== undefined)
      changes.phone = updateUserData.phone.trim();
    if (updateUserData.address !== undefined) {
      changes.address = this.normalizeAddress(updateUserData.address);
    }

    const updatedUser = await this.userModel
      .findByIdAndUpdate(
        id,
        { $set: changes },
        { new: true, runValidators: true },
      )
      .select('+auth0Subject')
      .exec();
    if (!updatedUser) throw new NotFoundException('User not found');
    return this.buildSafeUser(updatedUser);
  }

  async remove(id: string): Promise<SafeUser> {
    if (!this.hasObjectIdShape(id))
      throw new NotFoundException('User not found');
    const deletedUser = await this.userModel
      .findByIdAndDelete(id)
      .select('+auth0Subject')
      .exec();
    if (!deletedUser) throw new NotFoundException('User not found');
    return this.buildSafeUser(deletedUser);
  }

  async assertCanManage(requesterId: string, targetId: string): Promise<void> {
    if (!this.hasObjectIdShape(targetId))
      throw new NotFoundException('User not found');
    if (requesterId === targetId) return;
    await this.assertAdmin(requesterId);
  }

  async assertAdmin(userId: string): Promise<void> {
    if (!this.hasObjectIdShape(userId)) throw new UnauthorizedException();
    const user = await this.userModel
      .findById(userId)
      .select('role isActive')
      .exec();
    if (!user || user.isActive === false) throw new UnauthorizedException();
    if (user.role !== 'admin')
      throw new ForbiddenException('Administrator access required');
  }

  async acceptsAccessToken(
    userId: string,
    tokenVersion: number,
  ): Promise<boolean> {
    if (!this.hasObjectIdShape(userId)) return false;
    const user = await this.userModel
      .findById(userId)
      .select('isActive tokenVersion')
      .exec();
    return Boolean(
      user &&
        user.isActive !== false &&
        (user.tokenVersion ?? 0) === tokenVersion,
    );
  }

  async disable(id: string): Promise<void> {
    if (!this.hasObjectIdShape(id))
      throw new NotFoundException('User not found');
    const user = await this.userModel
      .findByIdAndUpdate(
        id,
        { $set: { isActive: false }, $inc: { tokenVersion: 1 } },
        { new: true },
      )
      .select('_id')
      .exec();
    if (!user) throw new NotFoundException('User not found');
  }
}
