import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateApiLogsTable1765209000000 implements MigrationInterface {
  name = 'CreateApiLogsTable1765209000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "api_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "conversation_id" uuid,
        "ai_provider_config_id" uuid,
        "provider" character varying(50) NOT NULL,
        "model" character varying(120),
        "method" character varying(16) NOT NULL,
        "endpoint" character varying(500) NOT NULL,
        "request_headers" jsonb,
        "request_body" jsonb,
        "response_status" integer,
        "response_headers" jsonb,
        "response_body" jsonb,
        "duration_ms" integer,
        "is_success" boolean NOT NULL DEFAULT true,
        "error_message" text,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_api_logs_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_api_logs_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_api_logs_conversation_id" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_api_logs_user_created_at" ON "api_logs" ("user_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_api_logs_user_provider_created_at" ON "api_logs" ("user_id", "provider", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_api_logs_user_provider_created_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_api_logs_user_created_at"`,
    );
    await queryRunner.query(`DROP TABLE "api_logs"`);
  }
}

