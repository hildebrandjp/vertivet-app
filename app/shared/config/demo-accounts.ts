import "server-only";

export const DEMO_PASSWORD = "VertivetDemo2026!";

export const DEMO_ACCOUNTS = [
  {
    id: "u_demo",
    firstName: "Alex",
    lastName: "Rivers",
    email: "alex.rivers@example.com",
    role: "owner",
    label: "Pet owner",
    token: "vertivet-owner-demo",
  },
  {
    id: "vet_demo",
    firstName: "Sarah",
    lastName: "Jenkins",
    email: "sarah.jenkins@example.com",
    role: "veterinarian",
    label: "Veterinarian",
    token: "vertivet-clinical-demo",
  },
  {
    id: "staff_demo",
    firstName: "Jamie",
    lastName: "Chen",
    email: "jamie.chen@example.com",
    role: "clinic_staff",
    label: "Clinic staff",
    token: "vertivet-staff-demo",
  },
  {
    id: "admin_demo",
    firstName: "Morgan",
    lastName: "Lee",
    email: "morgan.lee@example.com",
    role: "clinic_admin",
    label: "Clinic administrator",
    token: "vertivet-admin-demo",
  },
] as const;

export const OWNER_DEMO_ACCOUNT = DEMO_ACCOUNTS[0];

export function findDemoAccount(token: string) {
  return DEMO_ACCOUNTS.find((account) => account.token === token);
}

export function getDemoAccounts(audience: "owner" | "clinic") {
  return DEMO_ACCOUNTS.filter((account) =>
    audience === "owner" ? account.role === "owner" : account.role !== "owner",
  );
}
