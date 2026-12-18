import { requireRequestUserId } from '../auth/request-user-id';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Request as NestRequest,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  async create(@Body() createUserData: CreateUserDto) {
    const user = await this.usersService.create(createUserData);
    return {
      name: user.name,
      full_name: user.full_name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    };
  }

  @Get()
  async findAll(@NestRequest() request: Request) {
    await this.usersService.assertAdmin(requireRequestUserId(request));
    return this.usersService.findAll();
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @NestRequest() request: Request) {
    await this.usersService.assertCanManage(requireRequestUserId(request), id);
    return this.usersService.findOne(id);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
    @NestRequest() request: Request,
  ) {
    await this.usersService.assertCanManage(requireRequestUserId(request), id);
    return this.usersService.update(id, updateUserDto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @NestRequest() request: Request) {
    await this.usersService.assertAdmin(requireRequestUserId(request));
    await this.usersService.remove(id);
    return { message: `User with id ${id} successfully deleted` };
  }
}
