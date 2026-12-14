import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import {
  AdminCreateUserDto,
  AdminUpdateUserDto,
  AssignUserRoleDto,
  CreateRoleDto,
  UpdateRoleDto,
} from './dto/role.dto';
import { PERMISSIONS } from './roles.constants';
import { RolesService } from './roles.service';

@Controller('roles')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Get('permissions')
  @RequirePermissions(PERMISSIONS.ROLES_READ)
  getPermissions() {
    return this.rolesService.getPermissionCatalog();
  }

  @Get('users')
  @RequirePermissions(PERMISSIONS.USERS_READ)
  listUsers() {
    return this.rolesService.listUsers();
  }

  @Post('users')
  @RequirePermissions(PERMISSIONS.USERS_CREATE)
  createUser(@Body() dto: AdminCreateUserDto) {
    return this.rolesService.createUser(dto);
  }

  @Patch('users/:id')
  @RequirePermissions(PERMISSIONS.USERS_UPDATE)
  updateUser(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AdminUpdateUserDto,
  ) {
    return this.rolesService.updateUser(id, dto);
  }

  @Patch('users/:id/role')
  @RequirePermissions(PERMISSIONS.USERS_UPDATE)
  assignUserRole(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AssignUserRoleDto,
  ) {
    return this.rolesService.assignUserRole(id, dto.roleId);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.ROLES_READ)
  findAll() {
    return this.rolesService.findAll();
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.ROLES_READ)
  findOne(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.rolesService.findOne(id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ROLES_CREATE)
  create(@Body() dto: CreateRoleDto) {
    return this.rolesService.create(dto);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.ROLES_UPDATE)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.rolesService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.ROLES_DELETE)
  remove(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.rolesService.remove(id);
  }
}

