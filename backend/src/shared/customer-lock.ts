import { eq } from "drizzle-orm";
import type { db } from "../infra/database/db.js";
import { customers } from "../infra/database/schema.js";
import { ConflictError } from "./errors/app-error.js";

/**
 * Trava o cliente antes de mexer no saldo. A linha continua existindo depois da exclusão de dados (LGPD),
 * então é preciso conferir de novo, já com a trava, se ele não foi excluído no meio do caminho.
 */
export async function lockActiveCustomer(tx: Pick<typeof db, "select">, customerId: number) {
  const [customer] = await tx
    .select({ deletedAt: customers.deletedAt })
    .from(customers)
    .where(eq(customers.id, customerId))
    .for("update");
  if (!customer || customer.deletedAt) {
    throw new ConflictError("Este cliente teve os dados excluídos. A operação não foi feita.");
  }
}
