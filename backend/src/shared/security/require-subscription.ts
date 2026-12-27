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

  // Se for um usuário sem tenant ainda (novato), ignora a verificação
  if (user.role === "novato" && !user.tenantId) {
    return;
  }

  const status = user.subscriptionStatus;
  const periodEnd = user.subscriptionCurrentPeriodEnd;

  // Assinaturas ativas são sempre válidas
  if (status === "active") {
    return;
  }

  // Período de teste (trialing) é válido se a data de encerramento for futura ou ausente
  if (status === "trialing") {
    if (!periodEnd || new Date(periodEnd) > new Date()) {
      return;
    }
  }

  // Carência de inadimplência (grace period de 5 dias quando pastDueSince estiver registrado)
  if (isWithinGracePeriod(status, user.pastDueSince)) {
    return;
  }

  // Retorna HTTP 402 para sinalizar ao frontend que o pagamento é necessário
  throw new AppError(
    "Acesso suspenso. O período de testes (trial) terminou ou há pendências financeiras. Regularize sua assinatura nas configurações.",
    402
  );
}

/**
 * Variante para rotas de fechamento do PDV (ex.: fechar mesa/pedido ou turno de caixa),
 * permitindo concluir operações já abertas mesmo após expiração da assinatura.
 */
export async function requireSubscriptionOrClosingOnly(request: FastifyRequest, _reply: FastifyReply) {
  const user = request.user;

  if (!user) {
    throw new AppError("Não autenticado.", 401);
  }

  if (request.method === "GET" || request.method === "POST") {
    return;
  }

  return requireSubscription(request, _reply);
}
