import { Column, Entity, PrimaryColumn } from "typeorm";
import type { InvestigationModelRequestRecord } from "@/common/contracts/phase3/investigation-model-request.schema";
@Entity("ai_investigation_model_requests")
export class InvestigationModelRequestEntity {
 @PrimaryColumn("uuid") id!: string;
 @Column("uuid") ownerId!: string;
 @Column({ type: "uuid", nullable: true }) investigationId!: string | null;
 @Column("uuid") requestId!: string;
 @Column({ type: "varchar", length: 16 }) status!: string;
 @Column("timestamptz") createdAt!: Date;
 @Column("timestamptz") deadlineAt!: Date;
 @Column("jsonb") payload!: InvestigationModelRequestRecord;
}
