import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateNotificationsTable1765212000000 implements MigrationInterface {
  name = 'CreateNotificationsTable1765212000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."notifications_type_enum" AS ENUM('TASK_DUE_REMINDER')`,
    );

    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "task_id" uuid,
        "type" "public"."notifications_type_enum" NOT NULL DEFAULT 'TASK_DUE_REMINDER',
        "title" character varying(180) NOT NULL,
        "message" text NOT NULL,
        "due_date_key" character varying(10),
        "is_read" boolean NOT NULL DEFAULT false,
        "read_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_notifications_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_notifications_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_notifications_task_id" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_user_read_created" ON "notifications" ("user_id", "is_read", "created_at")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_notifications_task_due_reminder" ON "notifications" ("user_id", "task_id", "type", "due_date_key")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."UQ_notifications_task_due_reminder"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_notifications_user_read_created"`,
    );
    await queryRunner.query(`DROP TABLE "notifications"`);
    await queryRunner.query(`DROP TYPE "public"."notifications_type_enum"`);
  }
}

