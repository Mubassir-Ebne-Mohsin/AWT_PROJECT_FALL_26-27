import { Column, Entity, PrimaryColumn } from "typeorm";
import type { InvestigationStored } from "@/common/contracts/phase3/investigation-lifecycle.schema";
@Entity("ai_investigations")
export class SavedInvestigation {
  @PrimaryColumn("uuid") id!: string;
  @Column("uuid") ownerId!: string;
  @Column("uuid") designId!: string;
  @Column("uuid") requestId!: string;
  @Column({ type: "varchar", length: 16 }) status!: string;
  @Column("timestamptz") createdAt!: Date;
  @Column({ type: "timestamptz", nullable: true }) executionAt!: Date | null;
  @Column("jsonb") payload!: InvestigationStored;
}
