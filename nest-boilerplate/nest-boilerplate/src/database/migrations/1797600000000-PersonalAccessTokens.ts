import { MigrationInterface, QueryRunner } from "typeorm";

export class PersonalAccessTokens1797600000000 implements MigrationInterface {
  name = "PersonalAccessTokens1797600000000";

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE personal_access_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name varchar(80) NOT NULL,
        prefix varchar(24) NOT NULL UNIQUE,
        token_hash varchar(255) NOT NULL,
        scopes text[] NOT NULL,
        expires_at timestamptz NULL,
        last_used_at timestamptz NULL,
        revoked_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(
      "CREATE INDEX pat_user_id_idx ON personal_access_tokens (user_id, created_at DESC)",
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query("DROP TABLE personal_access_tokens");
  }
}
