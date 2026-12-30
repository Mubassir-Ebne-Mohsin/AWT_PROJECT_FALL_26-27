import { MigrationInterface, QueryRunner } from "typeorm";
export class AiInvestigations1797500000000 implements MigrationInterface {
  name = "AiInvestigations1797500000000";
  async up(q: QueryRunner): Promise<void> {
    await q.query("CREATE TABLE ai_investigations (id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, design_id uuid NOT NULL REFERENCES designs(id) ON DELETE CASCADE, request_id uuid NOT NULL, status varchar(16) NOT NULL CHECK(status IN ('draft','planned','running','completed','partial','cancelled','interrupted')), created_at timestamptz NOT NULL, execution_at timestamptz NULL, payload jsonb NOT NULL, UNIQUE(owner_id,request_id), CHECK(octet_length(payload::text)<=524288))");
    await q.query("CREATE UNIQUE INDEX ai_investigations_one_running ON ai_investigations ((true)) WHERE status='running'");
    await q.query("CREATE INDEX ai_investigations_owner_created ON ai_investigations(owner_id,created_at)");
    await q.query("CREATE INDEX ai_investigations_owner_execution ON ai_investigations(owner_id,execution_at)");
  }
  async down(q: QueryRunner): Promise<void> { await q.query("DROP TABLE ai_investigations"); }
}
