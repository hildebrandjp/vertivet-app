import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  type ClinicalOrder,
  ORDER_PAGE_SIZE,
  type OrderCommand,
  type OrderQuery,
  type OrdersPage,
} from "@/app/(clinical)/clinic/_lib/diagnostics";
import type { Member } from "@/server/practice/application/practice";
import { auditClinicalEvent } from "./audit";

const COMPLETE = ["released", "active", "completed"];

export function parseOrderCommand(
  input: Record<string, unknown>,
): OrderCommand | null {
  const text = (key: string) =>
    typeof input[key] === "string" ? input[key].trim() : "";
  const orderId = text("orderId");
  if (input.kind === "create_order") {
    const { orderKind } = input;
    const title = text("title");
    const patientId = text("patientId");
    const notes = text("notes");
    return (orderKind === "lab" || orderKind === "prescription") &&
      title &&
      title.length <= 160 &&
      patientId &&
      patientId.length <= 128 &&
      notes.length <= 1000
      ? { kind: "create_order", orderKind, title, patientId, notes }
      : null;
  }
  if (!orderId || orderId.length > 128) return null;
  if (input.kind === "record_result") {
    const result = text("result");
    const { outcome } = input;
    return result &&
      result.length <= 4000 &&
      (outcome === "normal" || outcome === "follow-up")
      ? { kind: input.kind, orderId, result, outcome }
      : null;
  }
  if (input.kind === "activate_prescription") {
    const refills = input.refills;
    return typeof refills === "number" &&
      Number.isInteger(refills) &&
      refills >= 0 &&
      refills <= 12
      ? { kind: input.kind, orderId, refills }
      : null;
  }
  return input.kind === "release_result" || input.kind === "authorize_refill"
    ? { kind: input.kind, orderId }
    : null;
}

export function clinicalOrders(db: Knex, member: Member) {
  const key = { clinic_id: member.clinicId };
  return {
    async list(query: OrderQuery): Promise<OrdersPage> {
      const base = db("clinical_orders as o")
        .join("patients as p", function () {
          this.on("o.clinic_id", "p.clinic_id").andOn("o.patient_id", "p.id");
        })
        .join("clients as c", function () {
          this.on("p.clinic_id", "c.clinic_id").andOn("p.client_id", "c.id");
        })
        .where("o.clinic_id", member.clinicId);
      if (query.query)
        base.whereRaw(
          "instr(lower(o.title || ' ' || o.id || ' ' || p.name || ' ' || c.name), lower(?)) > 0",
          [query.query],
        );
      const counts = { all: 0, pending: 0, completed: 0 };
      for (const { status, amount } of await base
        .clone()
        .select("o.status as status")
        .count<{ status: string; kind: string; amount: string | number }[]>({
          amount: "*",
        })
        .groupBy("o.status")) {
        counts.all += Number(amount);
        if (status === "ready") counts.pending += Number(amount);
        if (COMPLETE.includes(status)) counts.completed += Number(amount);
      }
      const total = counts[query.filter];
      const page = Math.min(
        query.page,
        Math.max(1, Math.ceil(total / ORDER_PAGE_SIZE)),
      );
      if (query.filter === "pending") base.where("o.status", "ready");
      if (query.filter === "completed") base.whereIn("o.status", COMPLETE);
      const rows = await base
        .select("o.*", "p.name as patientName", "p.species", "c.name as owner")
        .orderBy(
          ["o.ordered_at", "o.id"].map((column) => ({ column, order: "desc" })),
        )
        .limit(ORDER_PAGE_SIZE)
        .offset((page - 1) * ORDER_PAGE_SIZE);
      const refills = await db("clinical_audit_events as a")
        .leftJoin("users as u", "a.actor_id", "u.id")
        .where({
          "a.clinic_id": member.clinicId,
          "a.action": "order.authorize_refill",
        })
        .whereIn(
          "a.target_id",
          rows.map((row) => row.id),
        )
        .select(
          "a.target_id",
          "a.id",
          "a.created_at as authorizedAt",
          "u.name as clinician",
        )
        .orderBy(["a.created_at", "a.id"]);
      const byOrder = Map.groupBy(refills, (entry) => entry.target_id);
      const orders: ClinicalOrder[] = rows.map((row) => ({
        id: row.id,
        title: row.title,
        notes: row.notes,
        kind: row.kind,
        status: row.status,
        orderedAt: row.ordered_at,
        clinician: row.clinician,
        result: row.result,
        patient: {
          id: row.patient_id,
          name: row.patientName,
          owner: row.owner,
          species: row.species,
        },
        ...(row.kind === "prescription" && {
          refillsRemaining: row.refills_remaining,
          refillLog: (byOrder.get(row.id) ?? []).map(
            ({ id, authorizedAt, clinician }) => ({
              id,
              authorizedAt,
              clinician: clinician ?? "Clinician",
            }),
          ),
        }),
      }));
      const orderablePatients = await db("patients as p")
        .join("clients as c", function () {
          this.on("p.clinic_id", "c.clinic_id").andOn("p.client_id", "c.id");
        })
        .where("p.clinic_id", member.clinicId)
        .select("p.id", "p.name", "p.species", "c.name as owner")
        .orderBy(["p.name", "p.id"]);
      const summary = { pendingLab: 0, activeRx: 0, dispensed: 0, released: 0 };
      for (const { status, kind, amount } of await db("clinical_orders")
        .where(key)
        .select("status", "kind")
        .count<{ status: string; kind: string; amount: string | number }[]>({
          amount: "*",
        })
        .groupBy("status", "kind")) {
        if (status === "ready") summary.pendingLab += Number(amount);
        if (status === "active" && kind === "prescription")
          summary.activeRx += Number(amount);
        if (status === "released") summary.released += Number(amount);
        if (status === "completed" && kind === "prescription")
          summary.dispensed += Number(amount);
      }
      return { orders, orderablePatients, counts, summary, page, total };
    },
    change(command: OrderCommand) {
      return db.transaction(async (trx) => {
        if (command.kind === "create_order") {
          const patient = await trx("patients")
            .where({ ...key, id: command.patientId })
            .first();
          if (!patient) return null;
          const id = randomUUID();
          await trx("clinical_orders").insert({
            ...key,
            id,
            patient_id: patient.id,
            kind: command.orderKind,
            title: command.title,
            notes: command.notes,
            clinician: member.name,
            status: command.orderKind === "lab" ? "ordered" : "draft",
            ordered_at: new Date().toISOString(),
          });
          await auditClinicalEvent(trx, member, "order.created", id);
          return id;
        }
        const lookup = trx("clinical_orders").where({
          ...key,
          id: command.orderId,
        });
        let changed = 0;
        switch (command.kind) {
          case "record_result":
            changed = await lookup
              .where({ kind: "lab", status: "ordered" })
              .update({
                status: "ready",
                result: command.result,
                result_status: command.outcome,
              });
            break;
          case "release_result":
            changed = await lookup
              .where({ kind: "lab", status: "ready" })
              .whereNotNull("result")
              .whereNotNull("result_status")
              .update({
                status: "released",
                released_at: new Date().toISOString(),
                released_by: member.name,
              });
            break;
          case "activate_prescription":
            changed = await lookup
              .where({ kind: "prescription", status: "draft" })
              .update({ status: "active", refills_remaining: command.refills });
            break;
          case "authorize_refill":
            changed = await lookup
              .where({ kind: "prescription", status: "active" })
              .where("refills_remaining", ">", 0)
              .decrement("refills_remaining", 1);
            break;
        }
        if (!changed) return null;
        await auditClinicalEvent(
          trx,
          member,
          `order.${command.kind}`,
          command.orderId,
        );
        return command.orderId;
      });
    },
  };
}
