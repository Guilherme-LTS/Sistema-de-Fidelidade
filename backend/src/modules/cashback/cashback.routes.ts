import { FastifyInstance } from "fastify";
import { requireAuth } from "../../shared/security/require-auth.js";
import { requireRole } from "../../shared/security/require-role.js";
import { CASHIER_ROLES } from "../../shared/security/roles.js";
import { requireSubscription } from "../../shared/security/require-subscription.js";
import { cashbackController } from "./cashback.controller.js";

export async function cashbackRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  // Configurações (sem requireSubscription para evitar lock-out administrativo)
  app.get("/config", (req, rep) => cashbackController.getConfig(req, rep));
  app.put(
    "/config",
    { preHandler: [requireRole(["admin"])] },
    (req, rep) => cashbackController.updateConfig(req, rep)
  );

  // Consulta de carteira no balcão
  app.get(
    "/wallet/:cpf",
    { preHandler: [requireRole(CASHIER_ROLES)] },
    (req, rep) => cashbackController.getWallet(req, rep)
  );

  // Extrato e métricas ROI
  app.get(
    "/ledger",
    { preHandler: [requireRole(CASHIER_ROLES)] },
    (req, rep) => cashbackController.listLedger(req, rep)
  );
  app.get(
    "/metrics",
    { preHandler: [requireRole(CASHIER_ROLES)] },
    (req, rep) => cashbackController.getMetrics(req, rep)
  );

  // Operações de balcão (exigem assinatura ativa / trial válido)
  app.post(
    "/pin/request",
    { preHandler: [requireRole(CASHIER_ROLES), requireSubscription] },
    (req, rep) => cashbackController.requestPin(req, rep)
  );
  app.post(
    "/orders",
    { preHandler: [requireRole(CASHIER_ROLES), requireSubscription] },
    (req, rep) => cashbackController.processOrder(req, rep)
  );

  // Estornos cirúrgicos (sempre liberados para admin corrigir lançamentos)
  app.post(
    "/lots/:id/reverse",
    { preHandler: [requireRole(["admin"])] },
    (req, rep) => cashbackController.reverseLot(req, rep)
  );
  app.post(
    "/redemptions/:id/reverse",
    { preHandler: [requireRole(["admin"])] },
    (req, rep) => cashbackController.reverseRedemption(req, rep)
  );

  // Ajuste manual auditado
  app.post(
    "/adjust",
    { preHandler: [requireRole(["admin"]), requireSubscription] },
    (req, rep) => cashbackController.manualAdjust(req, rep)
  );
}
