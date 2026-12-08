import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAiConfigCapabilities1765212000000
  implements MigrationInterface
{
  name = 'AddAiConfigCapabilities1765212000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" ADD COLUMN IF NOT EXISTS "capabilities" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ai_provider_configs" DROP COLUMN IF EXISTS "capabilities"`,
    );
  }
}
