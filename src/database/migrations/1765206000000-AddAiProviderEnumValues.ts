import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiProviderEnumValues1765206000000 implements MigrationInterface {
  name = 'AddAiProviderEnumValues1765206000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."ai_provider_configs_provider_enum" ADD VALUE IF NOT EXISTS 'groq'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."ai_provider_configs_provider_enum" ADD VALUE IF NOT EXISTS 'openrouter'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."ai_provider_configs_provider_enum" ADD VALUE IF NOT EXISTS 'ollama_cloud'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."ai_provider_configs_provider_enum" ADD VALUE IF NOT EXISTS 'ollama_local'`,
    );
  }

  public async down(): Promise<void> {
    // PostgreSQL does not support removing individual enum values safely in-place.
  }
}

