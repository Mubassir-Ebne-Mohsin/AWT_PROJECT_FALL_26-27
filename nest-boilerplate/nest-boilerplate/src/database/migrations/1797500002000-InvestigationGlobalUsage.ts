import { MigrationInterface, QueryRunner } from "typeorm";
/** Anonymous aggregate survives account deletion; no account IDs, prompts or model replies. */
export class InvestigationGlobalUsage1797500002000 implements MigrationInterface {
 name = "InvestigationGlobalUsage1797500002000";
 async up(q: QueryRunner) {
  await q.query("LOCK TABLE ai_investigation_model_requests IN SHARE ROW EXCLUSIVE MODE");
  await q.query("CREATE TABLE ai_investigation_model_daily_usage (day date PRIMARY KEY, requests bigint NOT NULL CHECK(requests>=0))");
  await q.query("INSERT INTO ai_investigation_model_daily_usage(day,requests) SELECT (created_at AT TIME ZONE 'UTC')::date,count(*) FROM ai_investigation_model_requests GROUP BY 1");
  await q.query("CREATE FUNCTION sf_investigation_model_charge_daily() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO ai_investigation_model_daily_usage(day,requests) VALUES ((NEW.created_at AT TIME ZONE 'UTC')::date,1) ON CONFLICT(day) DO UPDATE SET requests=ai_investigation_model_daily_usage.requests+1; RETURN NEW; END; $$");
  await q.query("CREATE TRIGGER ai_investigation_model_charge_daily AFTER INSERT ON ai_investigation_model_requests FOR EACH ROW EXECUTE FUNCTION sf_investigation_model_charge_daily()");
 }
 async down(q: QueryRunner) {
  await q.query("DROP TRIGGER ai_investigation_model_charge_daily ON ai_investigation_model_requests");
  await q.query("DROP FUNCTION sf_investigation_model_charge_daily()");
  await q.query("DROP TABLE ai_investigation_model_daily_usage");
 }
}
