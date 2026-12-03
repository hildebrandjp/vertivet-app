import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import type { Member } from "@/server/practice/application/practice";

export function auditClinicalEvent(
  trx: Knex.Transaction,
  member: Member,
  action: string,
  targetId: string,
) {
  return trx("clinical_audit_events").insert({
    id: randomUUID(),
    clinic_id: member.clinicId,
    actor_id: member.userId,
    actor_role: member.role,
    action,
    target_id: targetId,
    created_at: new Date().toISOString(),
  });
}
