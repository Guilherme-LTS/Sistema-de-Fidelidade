import { FastifyInstance } from "fastify";
import { requireAuth } from "../../shared/security/require-auth.js";
import { requireRole } from "../../shared/security/require-role.js";
import { requireSubscription } from "../../shared/security/require-subscription.js";
import { requireConsumerAuth } from "../../shared/security/require-consumer-auth.js";
import { notificacoesController } from "./notificacoes.controller.js";

/**
 * Rotas B2B (Restaurante / Admin) registradas sob prefixo `/notificacoes`
 */
export async function notificacoesAdminRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requireSubscription);
  app.addHook("preHandler", requireRole(["admin"]));

  app.get("/config", (req, rep) => notificacoesController.getConfig(req, rep));
  app.put("/config", (req, rep) => notificacoesController.updateConfig(req, rep));
  app.get("/segmentos", (req, rep) => notificacoesController.getSegmentStats(req, rep));
  app.get("/campanhas", (req, rep) => notificacoesController.listCampaigns(req, rep));
  app.post(
    "/campanhas",
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "1 minute",
        },
      },
    },
    (req, rep) => notificacoesController.sendCampaign(req, rep)
  );
  app.post(
    "/teste-email",
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "1 minute",
        },
      },
    },
    (req, rep) => notificacoesController.sendTestEmail(req, rep)
  );
}

/**
 * Rotas B2C (Consumidor Final) registradas sob prefixo `/consumer/notificacoes`
 */
export async function notificacoesConsumerRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireConsumerAuth);

  app.get("/", (req, rep) => notificacoesController.listConsumer(req, rep));
  app.patch("/:id/read", (req, rep) => notificacoesController.markAsRead(req, rep));
  app.post("/read-all", (req, rep) => notificacoesController.markAllAsRead(req, rep));
  app.get("/preferencias", (req, rep) => notificacoesController.getConsumerPreferences(req, rep));
  app.put("/preferencias", (req, rep) => notificacoesController.updateConsumerPreferences(req, rep));
}

/**
 * Rotas públicas LGPD registradas sob prefixo `/public/notificacoes`
 */
export async function notificacoesPublicRoutes(app: FastifyInstance) {
  app.get(
    "/unsubscribe",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    (req, rep) => notificacoesController.unsubscribeByToken(req, rep)
  );
  app.post(
    "/unsubscribe",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    (req, rep) => notificacoesController.unsubscribeByToken(req, rep)
  );
}
