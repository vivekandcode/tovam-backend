import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiConfigQuotaSnapshot1765207000000
  implements MigrationInterface
{
  name = 'AddAiConfigQuotaSnapshot1765207000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" ADD COLUMN IF NOT EXISTS "quota_snapshot" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" ADD COLUMN IF NOT EXISTS "quota_updated_at" TIMESTAMPTZ`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" DROP COLUMN IF EXISTS "quota_updated_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" DROP COLUMN IF EXISTS "quota_snapshot"`,
    );
  }
}

