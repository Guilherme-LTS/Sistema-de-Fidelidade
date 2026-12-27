import { FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "../errors/app-error.js";

export const GRACE_PERIOD_DAYS = 5;

export function isWithinGracePeriod(
  status?: string | null,
  pastDueSince?: string | null
): boolean {
  if (status !== "past_due" || !pastDueSince) {
    return false;
  }
  const pastDueMs = new Date(pastDueSince).getTime();
  if (Number.isNaN(pastDueMs)) {
    return false;
  }
  return Date.now() - pastDueMs <= GRACE_PERIOD_DAYS * 86400_000;
}

function isSubscriptionActiveOrGrace(user: NonNullable<FastifyRequest["user"]>): boolean {
  // Se for um usuário sem tenant ainda (novato), ignora a verificação
  if (user.role === "novato" && !user.tenantId) {
    return true;
  }

  const status = user.subscriptionStatus;
  const periodEnd = user.subscriptionCurrentPeriodEnd;

  // Assinaturas ativas são sempre válidas
  if (status === "active") {
    return true;
  }

  // Período de teste (trialing) falha fechado: exige data de encerramento válida no futuro
  if (status === "trialing") {
    if (periodEnd && new Date(periodEnd) > new Date()) {
      return true;
    }
  }

  // Carência de inadimplência (grace period de 5 dias quando pastDueSince estiver registrado)
  if (isWithinGracePeriod(status, user.pastDueSince)) {
    return true;
  }

  return false;
}

/**
 * Middleware/Hook para garantir que o Tenant tenha uma assinatura ativa, trial válido ou esteja no período de carência (grace period).
 * Lojistas inadimplentes (após grace period) ou com trial vencido receberão erro HTTP 402 Payment Required.
 */
export async function requireSubscription(request: FastifyRequest, _reply: FastifyReply) {
  const user = request.user;

  if (!user) {
    throw new AppError("Não autenticado.", 401);
  }

  // Permite todas as requisições de leitura (Visualização de Dashboard, Clientes, etc.)
  // O bloqueio de assinatura só se aplica a mutações (POST, PUT, PATCH, DELETE)
  if (request.method === "GET") {
    return;
  }

  if (isSubscriptionActiveOrGrace(user)) {
    return;
  }

  // Retorna HTTP 402 para sinalizar ao frontend que o pagamento é necessário
  throw new AppError(
    "Acesso suspenso. O período de testes (trial) terminou ou há pendências financeiras. Regularize sua assinatura nas configurações.",
    402
  );
}

/**
 * Variante para rotas de fechamento do PDV (fechar turno de caixa ou quitar pedido aberto),
 * permitindo concluir operações já abertas mesmo após expiração da assinatura.
 */
export async function requireSubscriptionOrClosingOnly(request: FastifyRequest, _reply: FastifyReply) {
  const user = request.user;

  if (!user) {
    throw new AppError("Não autenticado.", 401);
  }

  if (request.method === "GET") {
    return;
  }

  if (isSubscriptionActiveOrGrace(user)) {
    return;
  }

  const routeUrl = (request.routeOptions?.url || request.url.split("?")[0]).replace(/\/+$/, "");

  if (request.method === "POST") {
    const isCloseShift =
      routeUrl === "/pdv/cash-shifts/:id/close" ||
      /^\/pdv\/cash-shifts\/[^/]+\/close$/.test(routeUrl);

    if (isCloseShift) {
      return;
    }

    const isCheckout =
      routeUrl === "/pdv/orders/:id/checkout" ||
      /^\/pdv\/orders\/[^/]+\/checkout$/.test(routeUrl);

    if (isCheckout) {
      if ((request.body as any)?.allowPartial === true) {
        throw new AppError(
          "Assinatura inativa: apenas quitação integral ou fechamento de turno é permitido.",
          402,
          "CLOSING_ONLY_MODE"
        );
      }
      return;
    }
  }

  return requireSubscription(request, _reply);
}
