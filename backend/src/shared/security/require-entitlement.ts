import { FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "../errors/app-error.js";
import { planLimitService } from "../../modules/billing/plan-limit.service.js";

/**
 * Middleware para proteger rotas do módulo PDV.
 * Bloqueia com HTTP 403 e código PDV_MODULE_DISABLED quando o tenant não tem pdv_enabled = true,
 * e com HTTP 402 e código PDV_ENTITLEMENT_REQUIRED quando o entitlement/trial do PDV expirou.
 * Exceção: permite Closing-Only (fechar turno aberto e quitar pedido aberto) em `past_due`,
 * delegando a decisão final para `requireSubscriptionOrClosingOnly`.
 */
export async function requirePdvEnabled(request: FastifyRequest, _reply: FastifyReply) {
  if (!request.user?.pdvEnabled) {
    throw new AppError(
      "O módulo PDV não está ativado neste estabelecimento.",
      403,
      "PDV_MODULE_DISABLED"
    );
  }

  const pathname = request.url.split("?")[0];
  const isClosingOnlyPath =
    request.method === "POST" &&
    (/^\/pdv\/cash-shifts\/[^/]+\/close$/.test(pathname) ||
      /^\/pdv\/orders\/[^/]+\/checkout$/.test(pathname));

  if (isClosingOnlyPath && request.user.subscriptionStatus === "past_due") {
    return;
  }

  const entitlements = await planLimitService.getTenantEntitlements(request.user.tenantId);
  if (!entitlements.pdvCore) {
    throw new AppError(
      "O acesso ao módulo PDV expirou ou requer assinatura ativa.",
      402,
      "PDV_ENTITLEMENT_REQUIRED"
    );
  }
}
