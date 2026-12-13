import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAppLookupsTable1765221000000 implements MigrationInterface {
  name = 'CreateAppLookupsTable1765221000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "app_lookups" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "type" character varying(60) NOT NULL,
        "key" character varying(120) NOT NULL,
        "value" text,
        "label" character varying(160),
        "metadata" jsonb,
        "is_active" boolean NOT NULL DEFAULT true,
        "sort_order" integer NOT NULL DEFAULT 0,
        "expires_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_app_lookups_id" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_app_lookups_type_key"
      ON "app_lookups" ("type", "key")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_app_lookups_type_active_sort"
      ON "app_lookups" ("type", "is_active", "sort_order")
    `);

    await queryRunner.query(`
      INSERT INTO "app_lookups" ("type", "key", "value", "label", "metadata", "sort_order")
      VALUES
        ('currency', 'INR', 'INR', 'Indian Rupee', '{"symbol":"₹"}'::jsonb, 1),
        ('currency', 'USD', 'USD', 'US Dollar', '{"symbol":"$"}'::jsonb, 2),
        ('currency', 'EUR', 'EUR', 'Euro', '{"symbol":"€"}'::jsonb, 3),
        ('currency', 'GBP', 'GBP', 'British Pound', '{"symbol":"£"}'::jsonb, 4),
        ('currency', 'AED', 'AED', 'UAE Dirham', '{"symbol":"د.إ"}'::jsonb, 5),
        ('currency', 'SGD', 'SGD', 'Singapore Dollar', '{"symbol":"S$"}'::jsonb, 6),
        ('currency', 'AUD', 'AUD', 'Australian Dollar', '{"symbol":"A$"}'::jsonb, 7),
        ('currency', 'CAD', 'CAD', 'Canadian Dollar', '{"symbol":"C$"}'::jsonb, 8),
        ('currency', 'JPY', 'JPY', 'Japanese Yen', '{"symbol":"¥"}'::jsonb, 9)
      ON CONFLICT ("type", "key") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_app_lookups_type_active_sort"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_app_lookups_type_key"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "app_lookups"`);
  }
}
