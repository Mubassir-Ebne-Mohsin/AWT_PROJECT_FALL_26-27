import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";

export const PAT_SCOPES = [
  "designs:read",
  "designs:write",
  "simulation:run",
  "region-lab:read",
  "region-lab:write",
] as const;

export type PatScope = (typeof PAT_SCOPES)[number];

@Entity("personal_access_tokens")
export class PersonalAccessToken {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Index("pat_user_id_idx")
  @Column({ type: "uuid" })
  userId!: string;

  @Column({ type: "varchar", length: 80 })
  name!: string;

  /** Public lookup prefix (12 hex chars after `sf_pat_`) for O(1) indexed lookup before argon2 verification. */
  @Index("pat_prefix_unique_idx", { unique: true })
  @Column({ type: "varchar", length: 24 })
  prefix!: string;

  @Column({ type: "varchar", length: 255 })
  tokenHash!: string;

  @Column({ type: "text", array: true })
  scopes!: PatScope[];

  @Column({ type: "timestamptz", nullable: true })
  expiresAt!: Date | null;

  @Column({ type: "timestamptz", nullable: true })
  lastUsedAt!: Date | null;

  @Column({ type: "timestamptz", nullable: true })
  revokedAt!: Date | null;

  @CreateDateColumn({ type: "timestamptz" })
  createdAt!: Date;
}
