import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateExpensesTables1765215000000 implements MigrationInterface {
  name = 'CreateExpensesTables1765215000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "expense_types" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "name" character varying(80) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_expense_types_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_expense_types_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_expense_types_user_id" ON "expense_types" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_expense_types_user_name" ON "expense_types" ("user_id", "name")`,
    );

    await queryRunner.query(`
      CREATE TABLE "expenses" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "expense_type_id" uuid,
        "type_name" character varying(80) NOT NULL,
        "description" character varying(500) NOT NULL,
        "amount" numeric(12,2) NOT NULL,
        "expense_date" date NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_expenses_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_expenses_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_expenses_expense_type_id" FOREIGN KEY ("expense_type_id") REFERENCES "expense_types"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_expenses_user_expense_date" ON "expenses" ("user_id", "expense_date")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_expenses_user_created_at" ON "expenses" ("user_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_expenses_user_type_id" ON "expenses" ("user_id", "expense_type_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_expenses_user_type_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_expenses_user_created_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_expenses_user_expense_date"`,
    );
    await queryRunner.query(`DROP TABLE "expenses"`);

    await queryRunner.query(
      `DROP INDEX "public"."UQ_expense_types_user_name"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_expense_types_user_id"`,
    );
    await queryRunner.query(`DROP TABLE "expense_types"`);
  }
}
