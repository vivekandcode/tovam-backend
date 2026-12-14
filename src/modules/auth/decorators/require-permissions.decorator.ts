import { SetMetadata } from '@nestjs/common';
import { Permission } from '../../roles/roles.constants';

export const PERMISSIONS_METADATA_KEY = 'required_permissions';

export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_METADATA_KEY, permissions);

