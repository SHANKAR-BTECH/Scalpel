/** The demo team. Fictional people at a fictional bank and telecom company. Safe to import in the browser. */
export type Role = "officer" | "supervisor" | "auditor" | "telco" | "police" | "sp" | "admin" | "victim";

export interface User { id: string; name: string; role: Role; org: string; title: string; home: string; can: string[] }

export const USERS: User[] = [
  { id: "priya", name: "Priya Nair", role: "officer", org: "Bharat Demo Bank", title: "Fraud officer", home: "/inbox",
    can: ["Opens police hold requests grouped into cases", "Follows the money and the phones", "Proposes exact holds and asks Telco-A to block phones"] },
  { id: "vikram", name: "Vikram Rao", role: "supervisor", org: "Bharat Demo Bank", title: "Fraud supervisor", home: "/approvals",
    can: ["Approves or rejects what the officer proposes (never their own)", "Watches every hold's deadlines"] },
  { id: "meera", name: "Meera Iyer", role: "auditor", org: "Bharat Demo Bank", title: "Compliance and audit", home: "/assure",
    can: ["Checks that holds match the traced money", "Downloads the evidence file for any case", "Proves nothing was edited later"] },
  { id: "imran", name: "Imran Shaikh", role: "telco", org: "Telco-A", title: "Telecom fraud analyst", home: "/telco",
    can: ["Finds the phone behind many cases (SIM boxes, shared handsets)", "Blocks handsets, SIMs and routes", "Refuses to block spoofed or protected numbers"] },
  { id: "ravi", name: "Ravi Menon", role: "telco", org: "Telco-A", title: "Shift lead, Telco-A fraud desk", home: "/telco",
    can: ["Imran's shift lead: the second person on big steps (blocking a gateway, barring a handset with many SIMs) and on any red check Imran overrules", "Signs on his own login, or sends the call back with a reason"] },
  { id: "io", name: "Sunil Pandey", role: "police", org: "Cyber Police (demo)", title: "Investigating officer, Cyber Crime PS", home: "/police",
    can: ["Fixes police requests the bank sent back, with Scalpel's fix", "Decides each hold with Scalpel's draft: refund to victims or keep", "Opens the case file: each victim's money, holds and call records"] },
  { id: "sp", name: "Anjali Mehta", role: "sp", org: "Cyber Police (demo)", title: "Superintendent of Police, Cyber", home: "/police",
    can: ["Answers Scalpel's brief on each refund order, then approves or sends it back", "Sees holds left undecided and each officer's numbers"] },
  { id: "victim", name: "Geeta Bose", role: "victim", org: "Fraud victim", title: "Complaint C00012, Kanpur", home: "/victim",
    can: ["See the progress of your complaint"] },
  { id: "asha", name: "Asha Kulkarni", role: "admin", org: "Scalpel demo", title: "Demo admin", home: "/admin",
    can: ["Resets the demo", "Moves the clock forward to show deadlines", "Sees whether the shared database is connected"] },
];

/** Who did the demo's seeded work at reset. Not people, and no one can sign in as them (sign-in reads USERS only).
 *  Two ids, because the seeded hold still goes through the two-person rule. */
export const SEED_USERS: User[] = [
  { id: "system:seed", name: "System (demo seed)", role: "officer", org: "Scalpel demo", title: "Seeded at reset", home: "/", can: [] },
  { id: "system:seed-check", name: "System (demo seed check)", role: "supervisor", org: "Scalpel demo", title: "Seeded at reset", home: "/", can: [] },
];

export const userById = (id: string) => USERS.find((u) => u.id === id) ?? SEED_USERS.find((u) => u.id === id);
export const ROLE_LABEL: Record<Role, string> = { victim: "Victim", officer: "Fraud officer", supervisor: "Supervisor", auditor: "Compliance", telco: "Telco-A analyst", police: "Police officer", sp: "Superintendent of Police", admin: "Admin" };
