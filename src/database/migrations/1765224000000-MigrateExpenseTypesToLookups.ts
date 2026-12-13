import { MigrationInterface, QueryRunner } from 'typeorm';

export class MigrateExpenseTypesToLookups1765224000000
  implements MigrationInterface
{
  name = 'MigrateExpenseTypesToLookups1765224000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "app_lookups" ("id", "type", "key", "value", "label", "metadata", "is_active", "sort_order", "created_at", "updated_at")
      SELECT
        et."id",
        'expense-type',
        et."user_id"::text || ':' || LOWER(TRIM(et."name")),
        et."name",
        et."name",
        jsonb_build_object('userId', et."user_id"::text),
        true,
        0,
        et."created_at",
        now()
      FROM "expense_types" et
      ON CONFLICT ("type", "key") DO NOTHING
    `);

    await queryRunner.query(`
      ALTER TABLE "expenses"
      DROP CONSTRAINT IF EXISTS "FK_expenses_expense_type_id"
    `);

    await queryRunner.query(`
      ALTER TABLE "expenses"
      ADD CONSTRAINT "FK_expenses_expense_type_lookup_id"
      FOREIGN KEY ("expense_type_id") REFERENCES "app_lookups"("id")
      ON DELETE SET NULL ON UPDATE NO ACTION
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_expense_types_user_name"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_expense_types_user_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "expense_types"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "expense_types" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "name" character varying(80) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_expense_types_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_expense_types_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_expense_types_user_id" ON "expense_types" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_expense_types_user_name" ON "expense_types" ("user_id", "name")`,
    );

    await queryRunner.query(`
      INSERT INTO "expense_types" ("id", "user_id", "name", "created_at")
      SELECT
        l."id",
        (l."metadata"->>'userId')::uuid,
        COALESCE(l."value", l."label", l."key"),
        l."created_at"
      FROM "app_lookups" l
      WHERE l."type" = 'expense-type' AND l."metadata"->>'userId' IS NOT NULL
      ON CONFLICT ("user_id", "name") DO NOTHING
    `);

    await queryRunner.query(`
      ALTER TABLE "expenses"
      DROP CONSTRAINT IF EXISTS "FK_expenses_expense_type_lookup_id"
    `);

    await queryRunner.query(`
      ALTER TABLE "expenses"
      ADD CONSTRAINT "FK_expenses_expense_type_id"
      FOREIGN KEY ("expense_type_id") REFERENCES "expense_types"("id")
      ON DELETE SET NULL ON UPDATE NO ACTION
    `);

    await queryRunner.query(
      `DELETE FROM "app_lookups" WHERE "type" = 'expense-type'`,
    );
  }
}
