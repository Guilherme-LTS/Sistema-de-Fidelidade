import { FastifyInstance } from "fastify";
import { cashRegisterRoutes } from "./cash-register/cash-register.routes.js";
import { catalogRoutes } from "./catalog/catalog.routes.js";
import { kdsRoutes } from "./kds/kds.routes.js";
import { ordersRoutes } from "./orders/orders.routes.js";
import { reportsRoutes } from "./reports/reports.routes.js";
import { tablesRoutes } from "./tables/tables.routes.js";

/**
 * Plugin agregador do módulo PDV (registrado sob o prefixo `/pdv` em app.ts).
 */
export async function pdvRoutes(app: FastifyInstance) {
  await app.register(catalogRoutes);
  await app.register(cashRegisterRoutes);
  await app.register(tablesRoutes);
  await app.register(kdsRoutes);
  await app.register(ordersRoutes);
  await app.register(reportsRoutes);
}
