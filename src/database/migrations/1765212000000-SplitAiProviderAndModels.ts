import { MigrationInterface, QueryRunner } from 'typeorm';

export class SplitAiProviderAndModels1765212000000
  implements MigrationInterface
{
  name = 'SplitAiProviderAndModels1765212000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" ADD COLUMN IF NOT EXISTS "is_enabled" boolean NOT NULL DEFAULT true`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ai_models" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "provider_config_id" uuid NOT NULL,
        "model" character varying(120) NOT NULL,
        "display_name" character varying(120),
        "is_active" boolean NOT NULL DEFAULT false,
        "is_enabled" boolean NOT NULL DEFAULT true,
        "priority" integer NOT NULL DEFAULT 0,
        "capabilities" jsonb,
        "quota_snapshot" jsonb,
        "quota_updated_at" TIMESTAMPTZ,
        "last_used_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ai_models" PRIMARY KEY ("id"),
        CONSTRAINT "FK_ai_models_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_ai_models_provider_config" FOREIGN KEY ("provider_config_id") REFERENCES "ai_provider_configs"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_ai_models_provider_model" ON "ai_models" ("provider_config_id", "model")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_models_user_enabled_priority" ON "ai_models" ("user_id", "is_enabled", "priority")`,
    );

    await queryRunner.query(
      `ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "ai_model_id" uuid`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_conversations_ai_model'
        ) THEN
          ALTER TABLE "conversations"
            ADD CONSTRAINT "FK_conversations_ai_model"
            FOREIGN KEY ("ai_model_id") REFERENCES "ai_models"("id") ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    await queryRunner.query(
      `ALTER TABLE "api_logs" ADD COLUMN IF NOT EXISTS "ai_model_id" uuid`,
    );

    // Migrate existing ai_provider_configs rows into ai_models
    await queryRunner.query(`
      INSERT INTO "ai_models" (
        "user_id",
        "provider_config_id",
        "model",
        "display_name",
        "is_active",
        "is_enabled",
        "priority",
        "capabilities",
        "quota_snapshot",
        "quota_updated_at",
        "last_used_at",
        "created_at",
        "updated_at"
      )
      SELECT
        "user_id",
        "id",
        "model",
        "label",
        "is_active",
        true,
        COALESCE("priority", 0),
        "capabilities",
        "quota_snapshot",
        "quota_updated_at",
        "last_used_at",
        "created_at",
        "updated_at"
      FROM "ai_provider_configs"
      WHERE "model" IS NOT NULL
      ON CONFLICT ("provider_config_id", "model") DO NOTHING
    `);

    // Backfill conversations.ai_model_id and api_logs.ai_model_id
    await queryRunner.query(`
      UPDATE "conversations" c
      SET "ai_model_id" = m."id"
      FROM "ai_models" m
      WHERE c."ai_provider_config_id" = m."provider_config_id"
        AND c."ai_model_id" IS NULL
    `);
    await queryRunner.query(`
      UPDATE "api_logs" l
      SET "ai_model_id" = m."id"
      FROM "ai_models" m
      WHERE l."ai_provider_config_id" = m."provider_config_id"
        AND l."ai_model_id" IS NULL
    `);

    // Drop old model-specific columns and index from ai_provider_configs
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_ai_provider_configs_user_provider_active"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" DROP COLUMN IF EXISTS "model"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" DROP COLUMN IF EXISTS "is_active"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" DROP COLUMN IF EXISTS "priority"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" DROP COLUMN IF EXISTS "capabilities"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" DROP COLUMN IF EXISTS "last_used_at"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" ADD COLUMN IF NOT EXISTS "model" character varying(120)`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" ADD COLUMN IF NOT EXISTS "is_active" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" ADD COLUMN IF NOT EXISTS "priority" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" ADD COLUMN IF NOT EXISTS "capabilities" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" ADD COLUMN IF NOT EXISTS "last_used_at" TIMESTAMPTZ`,
    );

    await queryRunner.query(`
      UPDATE "ai_provider_configs" p
      SET
        "model" = m."model",
        "is_active" = m."is_active",
        "priority" = m."priority",
        "capabilities" = m."capabilities",
        "last_used_at" = m."last_used_at"
      FROM "ai_models" m
      WHERE m."provider_config_id" = p."id"
    `);

    await queryRunner.query(
      `ALTER TABLE "api_logs" DROP COLUMN IF EXISTS "ai_model_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversations" DROP CONSTRAINT IF EXISTS "FK_conversations_ai_model"`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversations" DROP COLUMN IF EXISTS "ai_model_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "ai_models"`);
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" DROP COLUMN IF EXISTS "is_enabled"`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ai_provider_configs_user_provider_active" ON "ai_provider_configs" ("user_id", "provider", "is_active")`,
    );
  }
}

