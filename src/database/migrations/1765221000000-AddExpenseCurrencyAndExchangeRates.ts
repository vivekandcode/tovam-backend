import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExpenseCurrencyAndExchangeRates1765221000000
  implements MigrationInterface
{
  name = 'AddExpenseCurrencyAndExchangeRates1765221000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "expenses" ADD "currency" character varying(10) NOT NULL DEFAULT 'INR'`,
    );

    await queryRunner.query(`
      CREATE TABLE "exchange_rates" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "base_currency" character varying(10) NOT NULL DEFAULT 'USD',
        "target_currency" character varying(10) NOT NULL,
        "rate" numeric(18,8) NOT NULL,
        "fetched_at" TIMESTAMPTZ NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_exchange_rates_id" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_exchange_rates_base_target" ON "exchange_rates" ("base_currency", "target_currency")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."UQ_exchange_rates_base_target"`,
    );
    await queryRunner.query(`DROP TABLE "exchange_rates"`);
    await queryRunner.query(`ALTER TABLE "expenses" DROP COLUMN "currency"`);
  }
}
