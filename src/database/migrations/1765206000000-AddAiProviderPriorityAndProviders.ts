import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiProviderPriorityAndProviders1765206000000
  implements MigrationInterface
{
  name = 'AddAiProviderPriorityAndProviders1765206000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "ai_provider_configs_provider_enum" ADD VALUE IF NOT EXISTS 'groq'`,
    );
    await queryRunner.query(
      `ALTER TYPE "ai_provider_configs_provider_enum" ADD VALUE IF NOT EXISTS 'openrouter'`,
    );
    await queryRunner.query(
      `ALTER TYPE "ai_provider_configs_provider_enum" ADD VALUE IF NOT EXISTS 'ollama_cloud'`,
    );
    await queryRunner.query(
      `ALTER TYPE "ai_provider_configs_provider_enum" ADD VALUE IF NOT EXISTS 'ollama_local'`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" ADD COLUMN IF NOT EXISTS "priority" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" DROP COLUMN IF EXISTS "priority"`,
    );
  }
}

