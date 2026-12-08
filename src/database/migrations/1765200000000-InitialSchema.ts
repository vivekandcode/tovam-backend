import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1765200000000 implements MigrationInterface {
  name = 'InitialSchema1765200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

    await queryRunner.query(
      `CREATE TYPE "public"."tasks_status_enum" AS ENUM('todo', 'in_progress', 'done')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."ai_provider_configs_provider_enum" AS ENUM('gemini', 'openai', 'anthropic')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."conversations_status_enum" AS ENUM('ACTIVE', 'ARCHIVED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."messages_role_enum" AS ENUM('SYSTEM', 'USER', 'ASSISTANT', 'TOOL')`,
    );

    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(120) NOT NULL,
        "email" character varying(255) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_users_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_users_email" ON "users" ("email")`,
    );

    await queryRunner.query(`
      CREATE TABLE "tasks" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "title" character varying(180) NOT NULL,
        "description" text,
        "status" "public"."tasks_status_enum" NOT NULL DEFAULT 'todo',
        "due_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_tasks_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_tasks_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_tasks_status_created_at" ON "tasks" ("status", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_tasks_user_id" ON "tasks" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_tasks_user_status_created_at" ON "tasks" ("user_id", "status", "created_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "ai_provider_configs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "provider" "public"."ai_provider_configs_provider_enum" NOT NULL,
        "label" character varying(100),
        "model" character varying(120) NOT NULL,
        "base_url" character varying(255),
        "api_format" character varying(30) NOT NULL DEFAULT 'OPENAI_COMPATIBLE',
        "encrypted_api_key" text NOT NULL,
        "key_hint" character varying(24) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT false,
        "last_used_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ai_provider_configs_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_ai_provider_configs_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_ai_provider_configs_user_id" ON "ai_provider_configs" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ai_provider_configs_user_provider_active" ON "ai_provider_configs" ("user_id", "provider", "is_active")`,
    );

    await queryRunner.query(`
      CREATE TABLE "conversations" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "task_id" uuid,
        "title" character varying(180) NOT NULL,
        "status" "public"."conversations_status_enum" NOT NULL DEFAULT 'ACTIVE',
        "ai_provider_config_id" uuid,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_conversations_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_conversations_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_conversations_task_id" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_conversations_ai_provider_config_id" FOREIGN KEY ("ai_provider_config_id") REFERENCES "ai_provider_configs"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_conversations_user_status_updated_at" ON "conversations" ("user_id", "status", "updated_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_conversations_task_id" ON "conversations" ("task_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_conversations_ai_provider_config_id" ON "conversations" ("ai_provider_config_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "messages" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "conversation_id" uuid NOT NULL,
        "role" "public"."messages_role_enum" NOT NULL,
        "content" text,
        "provider" character varying(50),
        "model" character varying(120),
        "metadata" jsonb,
        "token_count" integer,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_messages_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_messages_conversation_id" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_messages_conversation_created_at" ON "messages" ("conversation_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_messages_role" ON "messages" ("role")`,
    );

    await queryRunner.query(`
      CREATE TABLE "conversation_summaries" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "conversation_id" uuid NOT NULL,
        "summary" text NOT NULL,
        "covers_until_message_id" uuid,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_conversation_summaries_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_conversation_summaries_conversation_id" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_conversation_summaries_covers_until_message_id" FOREIGN KEY ("covers_until_message_id") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_conversation_summaries_conversation_id" ON "conversation_summaries" ("conversation_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_conversation_summaries_covers_until_message_id" ON "conversation_summaries" ("covers_until_message_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "user_memories" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "category" character varying(80),
        "content" text NOT NULL,
        "source_conversation_id" uuid,
        "importance" smallint NOT NULL DEFAULT 3,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_memories_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_user_memories_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_user_memories_source_conversation_id" FOREIGN KEY ("source_conversation_id") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_user_memories_user_active_importance" ON "user_memories" ("user_id", "is_active", "importance")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_user_memories_user_category" ON "user_memories" ("user_id", "category")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_user_memories_source_conversation_id" ON "user_memories" ("source_conversation_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_user_memories_source_conversation_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_user_memories_user_category"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_user_memories_user_active_importance"`,
    );
    await queryRunner.query(`DROP TABLE "user_memories"`);

    await queryRunner.query(
      `DROP INDEX "public"."IDX_conversation_summaries_covers_until_message_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_conversation_summaries_conversation_id"`,
    );
    await queryRunner.query(`DROP TABLE "conversation_summaries"`);

    await queryRunner.query(`DROP INDEX "public"."IDX_messages_role"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_messages_conversation_created_at"`,
    );
    await queryRunner.query(`DROP TABLE "messages"`);

    await queryRunner.query(
      `DROP INDEX "public"."IDX_conversations_ai_provider_config_id"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_conversations_task_id"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_conversations_user_status_updated_at"`,
    );
    await queryRunner.query(`DROP TABLE "conversations"`);

    await queryRunner.query(
      `DROP INDEX "public"."IDX_ai_provider_configs_user_provider_active"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ai_provider_configs_user_id"`,
    );
    await queryRunner.query(`DROP TABLE "ai_provider_configs"`);

    await queryRunner.query(
      `DROP INDEX "public"."IDX_tasks_user_status_created_at"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_tasks_user_id"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_tasks_status_created_at"`);
    await queryRunner.query(`DROP TABLE "tasks"`);

    await queryRunner.query(`DROP INDEX "public"."IDX_users_email"`);
    await queryRunner.query(`DROP TABLE "users"`);

    await queryRunner.query(`DROP TYPE "public"."messages_role_enum"`);
    await queryRunner.query(`DROP TYPE "public"."conversations_status_enum"`);
    await queryRunner.query(
      `DROP TYPE "public"."ai_provider_configs_provider_enum"`,
    );
    await queryRunner.query(`DROP TYPE "public"."tasks_status_enum"`);
  }
}

