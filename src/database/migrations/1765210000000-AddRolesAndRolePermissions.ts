import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  ALL_PERMISSIONS,
  DEFAULT_USER_PERMISSIONS,
} from '../../modules/roles/roles.constants';

export class AddRolesAndRolePermissions1765210000000
  implements MigrationInterface
{
  name = 'AddRolesAndRolePermissions1765210000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "roles" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(80) NOT NULL,
        "description" character varying(255),
        "is_root" boolean NOT NULL DEFAULT false,
        "is_system" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_roles" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_roles_name" ON "roles" ("name")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "role_permissions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "role_id" uuid NOT NULL,
        "permission" character varying(100) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_role_permissions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_role_permissions_role" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_role_permissions_role_perm" ON "role_permissions" ("role_id", "permission")`,
    );

    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "role_id" uuid`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_users_role'
        ) THEN
          ALTER TABLE "users"
            ADD CONSTRAINT "FK_users_role"
            FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    const rootRows = (await queryRunner.query(
      `INSERT INTO "roles" ("name", "description", "is_root", "is_system")
       VALUES ('root', 'Full system access (protected)', true, true)
       ON CONFLICT ("name") DO UPDATE SET "is_root" = true, "is_system" = true
       RETURNING "id"`,
    )) as Array<{ id: string }>;
    const rootRoleId = rootRows[0].id;

    for (const permission of ALL_PERMISSIONS) {
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "permission")
         VALUES ($1, $2)
         ON CONFLICT ("role_id", "permission") DO NOTHING`,
        [rootRoleId, permission],
      );
    }

    const userRows = (await queryRunner.query(
      `INSERT INTO "roles" ("name", "description", "is_root", "is_system")
       VALUES ('user', 'Standard workspace user', false, true)
       ON CONFLICT ("name") DO UPDATE SET "is_system" = true
       RETURNING "id"`,
    )) as Array<{ id: string }>;
    const userRoleId = userRows[0].id;

    for (const permission of DEFAULT_USER_PERMISSIONS) {
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "permission")
         VALUES ($1, $2)
         ON CONFLICT ("role_id", "permission") DO NOTHING`,
        [userRoleId, permission],
      );
    }

    // Assign existing seeded users without a role to root so they retain admin access
    await queryRunner.query(
      `UPDATE "users" SET "role_id" = $1 WHERE "role_id" IS NULL`,
      [rootRoleId],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "FK_users_role"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "role_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "role_permissions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "roles"`);
  }
}

