export type TeamRole = "admin" | "gerente" | "operador" | "garcom" | "cozinha" | "novato";

export const OPERATIONAL_ROLES: TeamRole[] = ["gerente", "operador", "garcom", "cozinha"];
export const CASHIER_ROLES: TeamRole[] = ["admin", "gerente", "operador"];
export const ALL_ACTIVE_TEAM_ROLES: TeamRole[] = ["admin", "gerente", "operador", "garcom", "cozinha"];
export const SUPERVISOR_ROLES: TeamRole[] = ["admin", "gerente"];
