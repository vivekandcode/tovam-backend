export const PERMISSIONS = {
  TASKS_READ: 'tasks:read',
  TASKS_CREATE: 'tasks:create',
  TASKS_UPDATE: 'tasks:update',
  TASKS_DELETE: 'tasks:delete',

  ASSISTANT_CHAT: 'assistant:chat',
  ASSISTANT_MANAGE_CONVERSATIONS: 'assistant:manage_conversations',

  LLMS_READ: 'llms:read',
  LLMS_CREATE: 'llms:create',
  LLMS_UPDATE: 'llms:update',
  LLMS_DELETE: 'llms:delete',

  API_LOGS_READ: 'api_logs:read',

  NOTIFICATIONS_READ: 'notifications:read',
  NOTIFICATIONS_MANAGE: 'notifications:manage',

  ROLES_READ: 'roles:read',
  ROLES_CREATE: 'roles:create',
  ROLES_UPDATE: 'roles:update',
  ROLES_DELETE: 'roles:delete',

  USERS_READ: 'users:read',
  USERS_CREATE: 'users:create',
  USERS_UPDATE: 'users:update',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export interface PermissionDefinition {
  key: Permission;
  label: string;
  description: string;
}

export interface PermissionModuleGroup {
  module: string;
  label: string;
  permissions: PermissionDefinition[];
}

export const PERMISSION_GROUPS: PermissionModuleGroup[] = [
  {
    module: 'tasks',
    label: 'Tasks',
    permissions: [
      { key: PERMISSIONS.TASKS_READ, label: 'View tasks', description: 'List and inspect tasks' },
      { key: PERMISSIONS.TASKS_CREATE, label: 'Create tasks', description: 'Add new tasks' },
      { key: PERMISSIONS.TASKS_UPDATE, label: 'Edit tasks', description: 'Update task details and status' },
      { key: PERMISSIONS.TASKS_DELETE, label: 'Delete tasks', description: 'Remove tasks' },
    ],
  },
  {
    module: 'assistant',
    label: 'AI Assistant',
    permissions: [
      { key: PERMISSIONS.ASSISTANT_CHAT, label: 'Chat with assistant', description: 'Send messages to the AI assistant' },
      { key: PERMISSIONS.ASSISTANT_MANAGE_CONVERSATIONS, label: 'Manage conversations', description: 'Rename, archive, or delete chat threads' },
    ],
  },
  {
    module: 'llms',
    label: 'LLMs',
    permissions: [
      { key: PERMISSIONS.LLMS_READ, label: 'View LLMs', description: 'List configured AI providers and models' },
      { key: PERMISSIONS.LLMS_CREATE, label: 'Add LLMs', description: 'Create new LLM configurations' },
      { key: PERMISSIONS.LLMS_UPDATE, label: 'Edit LLMs', description: 'Update, activate, or reorder LLMs' },
      { key: PERMISSIONS.LLMS_DELETE, label: 'Delete LLMs', description: 'Remove LLM configurations' },
    ],
  },
  {
    module: 'api_logs',
    label: 'API Logs',
    permissions: [
      { key: PERMISSIONS.API_LOGS_READ, label: 'View API logs', description: 'Inspect outbound AI provider request logs' },
    ],
  },
  {
    module: 'notifications',
    label: 'Notifications',
    permissions: [
      { key: PERMISSIONS.NOTIFICATIONS_READ, label: 'View notifications', description: 'View reminders and alerts' },
      { key: PERMISSIONS.NOTIFICATIONS_MANAGE, label: 'Manage notifications', description: 'Mark notifications read or delete them' },
    ],
  },
  {
    module: 'roles',
    label: 'Roles & Permissions',
    permissions: [
      { key: PERMISSIONS.ROLES_READ, label: 'View roles', description: 'List roles and their permissions' },
      { key: PERMISSIONS.ROLES_CREATE, label: 'Create roles', description: 'Create new roles' },
      { key: PERMISSIONS.ROLES_UPDATE, label: 'Edit roles', description: 'Update role details and permissions' },
      { key: PERMISSIONS.ROLES_DELETE, label: 'Delete roles', description: 'Delete custom roles' },
    ],
  },
  {
    module: 'users',
    label: 'Users',
    permissions: [
      { key: PERMISSIONS.USERS_READ, label: 'View users', description: 'List application users' },
      { key: PERMISSIONS.USERS_CREATE, label: 'Create users', description: 'Add new application users' },
      { key: PERMISSIONS.USERS_UPDATE, label: 'Edit users', description: 'Update user details, status, and roles' },
    ],
  },
];

export const ALL_PERMISSIONS: Permission[] = Object.values(PERMISSIONS);

export const DEFAULT_USER_PERMISSIONS: Permission[] = [
  PERMISSIONS.TASKS_READ,
  PERMISSIONS.TASKS_CREATE,
  PERMISSIONS.TASKS_UPDATE,
  PERMISSIONS.TASKS_DELETE,
  PERMISSIONS.ASSISTANT_CHAT,
  PERMISSIONS.ASSISTANT_MANAGE_CONVERSATIONS,
  PERMISSIONS.LLMS_READ,
  PERMISSIONS.LLMS_CREATE,
  PERMISSIONS.LLMS_UPDATE,
  PERMISSIONS.LLMS_DELETE,
  PERMISSIONS.API_LOGS_READ,
  PERMISSIONS.NOTIFICATIONS_READ,
  PERMISSIONS.NOTIFICATIONS_MANAGE,
];

