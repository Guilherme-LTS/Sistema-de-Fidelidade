import { FastifyInstance } from "fastify";
import { requireAuth } from "../../shared/security/require-auth.js";
import { requireRole } from "../../shared/security/require-role.js";
import { requireSubscription } from "../../shared/security/require-subscription.js";
import { captacaoController } from "./captacao.controller.js";

/**
 * Rotas B2B registradas sob `/captacao`
 */
export async function captacaoAdminRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requireSubscription);
  app.addHook("preHandler", requireRole(["admin"]));

  app.get("/bonus-config", (req, rep) => captacaoController.getBonusConfig(req, rep));
  app.put("/bonus-config", (req, rep) => captacaoController.updateBonusConfig(req, rep));
  app.get("/avaliacoes", (req, rep) => captacaoController.listReviews(req, rep));
}

/**
 * Rotas públicas B2C sem senha registradas sob `/public/captacao`
 */
export async function captacaoPublicRoutes(app: FastifyInstance) {
  app.get("/tenants/:slug/bonus-offers", (req, rep) =>
    captacaoController.getPublicBonusOffers(req, rep)
  );

  app.post(
    "/email/request-otp",
    { config: { rateLimit: { max: 8, timeWindow: "1 minute" } } },
    (req, rep) => captacaoController.requestEmailOtp(req, rep)
  );

  app.post(
    "/email/verify-otp",
    { config: { rateLimit: { max: 12, timeWindow: "1 minute" } } },
    (req, rep) => captacaoController.verifyEmailOtp(req, rep)
  );

  app.post(
    "/phone",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    (req, rep) => captacaoController.capturePhone(req, rep)
  );

  app.post(
    "/avaliacao",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    (req, rep) => captacaoController.submitReview(req, rep)
  );
}
