import { MigrationInterface, QueryRunner } from "typeorm";
export class InvestigationModelRequests1797500001000 implements MigrationInterface {
 name = "InvestigationModelRequests1797500001000";
 async up(q: QueryRunner) {
  await q.query("CREATE UNIQUE INDEX ai_investigations_model_owner_identity ON ai_investigations(owner_id,id)");
  await q.query("CREATE TABLE ai_investigation_model_requests (id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, investigation_id uuid NULL, request_id uuid NOT NULL, status varchar(16) NOT NULL CHECK(status IN ('running','completed','failed','interrupted')), created_at timestamptz NOT NULL, deadline_at timestamptz NOT NULL, payload jsonb NOT NULL, UNIQUE(owner_id, request_id), FOREIGN KEY(owner_id,investigation_id) REFERENCES ai_investigations(owner_id,id) ON DELETE SET NULL (investigation_id), CHECK(octet_length(payload::text)<=32768))");
  await q.query("CREATE UNIQUE INDEX ai_investigation_model_one_running ON ai_investigation_model_requests ((true)) WHERE status='running'");
  await q.query("CREATE INDEX ai_investigation_model_investigation ON ai_investigation_model_requests(investigation_id)");
  await q.query("CREATE INDEX ai_investigation_model_owner_created ON ai_investigation_model_requests(owner_id,created_at)");
 }
 async down(q: QueryRunner) { await q.query("DROP TABLE ai_investigation_model_requests"); await q.query("DROP INDEX ai_investigations_model_owner_identity"); }
}
