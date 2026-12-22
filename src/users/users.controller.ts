import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccountSecurityService } from '../auth/account-security.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import type { AuthenticatedUser, RequestWithContext } from '../common/types';
import {
  CreateUserDto,
  UpdatePermissionOverridesDto,
  UpdateProfileDto,
  UpdateUserDto,
  UpdateUserStatusDto,
  UserQueryDto,
} from './dto/user.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly security: AccountSecurityService,
  ) {}

  @Get()
  @RequirePermissions('users', 'view')
  list(@Query() query: UserQueryDto) {
    return this.users.list(query);
  }

  @Get(':id')
  @RequirePermissions('users', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Post()
  @RequirePermissions('users', 'create')
  create(
    @Body() dto: CreateUserDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.users.create(dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Patch(':id')
  @RequirePermissions('users', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.users.update(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Patch(':id/status')
  @RequirePermissions('users', 'update')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.users.updateStatus(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  /** Turns two-factor login off for someone who lost their phone and codes. */
  @Post(':id/reset-2fa')
  @RequirePermissions('users', 'manage')
  resetTwoFactor(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.security.resetFor(id, user.id);
  }

  @Patch(':id/permission-overrides')
  @RequirePermissions('permissions', 'manage')
  updatePermissionOverrides(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePermissionOverridesDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.users.updatePermissionOverrides(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}

@ApiTags('profile')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('profile')
export class ProfileController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('profile', 'view')
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.users.getProfile(user.id);
  }

  @Patch()
  @RequirePermissions('profile', 'update')
  updateProfile(
    @Body() dto: UpdateProfileDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.users.updateProfile(user.id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
