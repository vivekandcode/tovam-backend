import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateUserSettingsKeyValue1765227000000
  implements MigrationInterface
{
  name = 'UpdateUserSettingsKeyValue1765227000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "user_settings"
      ADD COLUMN IF NOT EXISTS "setting" character varying(80),
      ADD COLUMN IF NOT EXISTS "value" text
    `);

    await queryRunner.query(`
      UPDATE "user_settings"
      SET "setting" = 'currency',
          "value" = COALESCE("currency", 'INR')
      WHERE "setting" IS NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "user_settings"
      ALTER COLUMN "setting" SET NOT NULL,
      ALTER COLUMN "value" SET NOT NULL
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_user_settings_user_id"`,
    );

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_user_settings_user_setting"
      ON "user_settings" ("user_id", "setting")
    `);

    await queryRunner.query(`
      ALTER TABLE "user_settings"
      DROP COLUMN IF EXISTS "currency"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "user_settings"
      ADD COLUMN IF NOT EXISTS "currency" character varying(10) NOT NULL DEFAULT 'INR'
    `);

    await queryRunner.query(`
      UPDATE "user_settings"
      SET "currency" = LEFT("value", 10)
      WHERE "setting" = 'currency'
    `);

    await queryRunner.query(`
      DELETE FROM "user_settings"
      WHERE "setting" <> 'currency'
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_user_settings_user_setting"`,
    );

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_user_settings_user_id"
      ON "user_settings" ("user_id")
    `);

    await queryRunner.query(`
      ALTER TABLE "user_settings"
      DROP COLUMN IF EXISTS "setting",
      DROP COLUMN IF EXISTS "value"
    `);
  }
}
