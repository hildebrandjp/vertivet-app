import "server-only";
import { requireClinician } from "@/app/shared/server/clinical-session";
import { portalApiRequest } from "@/app/shared/server/portal-session";
import { changeDemoOrder, getDemoOrders } from "./demo-diagnostics";
import {
  ORDER_PAGE_SIZE,
  type OrderCommand,
  type OrderQuery,
  type OrdersPage,
} from "./diagnostics";
import { hasClinicalPermission } from "./permissions";

export async function getOrders(query: OrderQuery): Promise<OrdersPage | null> {
  const session = await requireClinician();
  if (!hasClinicalPermission(session.clinician.role, "clinicalCare"))
    return null;
  if (session.demo) return getDemoOrders(query);
  const params = new URLSearchParams({
    status: query.filter,
    q: query.query,
    page: String(query.page),
    pageSize: String(ORDER_PAGE_SIZE),
  });
  const result = await portalApiRequest<OrdersPage>(
    "clinic",
    `/clinical/diagnostics?${params}`,
    { token: session.token },
  );
  if (!result.ok || !result.data)
    throw new Error("Could not load prescriptions and diagnostics.");
  return result.data;
}

export async function updateOrder(command: OrderCommand): Promise<boolean> {
  const session = await requireClinician();
  if (!hasClinicalPermission(session.clinician.role, "clinicalCare"))
    return false;
  if (session.demo) return changeDemoOrder(command, session.clinician);
  // The API must enforce clinic tenancy, allowed transitions, and audit writes.
  const result = await portalApiRequest("clinic", "/clinical/commands", {
    token: session.token,
    method: "POST",
    body: command,
  });
  return result.ok;
}
