import { FastifyReply, FastifyRequest } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { AppError, UnauthorizedError, ForbiddenError } from "../errors/app-error.js";
import { supabaseAuthGateway } from "../../infra/auth/supabase-auth.gateway.js";
import { db } from "../../infra/database/db.js";
import { tenantUsers } from "../../infra/database/schema.js";
import { verifyOperatorToken } from "./operator-token.js";
import type { TeamRole } from "./roles.js";

export type AuthenticatedUser = {
  authUserId: string;
  tenantUserId: string;
  tenantId: string;
  tenantName: string;
  tenantLogoUrl?: string | null;
  pointName?: string | null;
  role: TeamRole;
  email?: string;
  phone?: string | null;
  name: string;
  subscriptionStatus?: string | null;
  subscriptionCurrentPeriodEnd?: string | null;
  subscriptionPriceId?: string | null;
  cancelAtPeriodEnd?: boolean;
  trialOnboardingShown?: boolean;
  loyaltyEnabled?: boolean;
  cashbackEnabled?: boolean;
  pdvEnabled?: boolean;
  defaultServiceFeeBps?: number;
  pastDueSince?: string | null;
  maxDiscountBps?: number;
  hasPin?: boolean;
};

// Declaração para estender o FastifyRequest com a propriedade do usuário autenticado
declare module "fastify" {
  interface FastifyRequest {
    user?: AuthenticatedUser;
  }
}



/**
 * Middleware/Hook para requerer autenticação via JWT do Supabase e carregar perfil de tenant.
 */
export async function requireAuth(request: FastifyRequest, _reply: FastifyReply) {
  if (request.method === "OPTIONS") return;

  const authHeader = request.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new UnauthorizedError("Token de acesso não fornecido ou inválido.");
  }

  const token = authHeader.split(" ")[1];

  // 1. Validar o token JWT contra o Supabase Auth
  const supabaseUser = await supabaseAuthGateway.getUser(token);
  if (!supabaseUser) {
    throw new UnauthorizedError("Token inválido ou expirado.");
  }

  const requestedTenantId = request.headers["x-tenant-id"] as string | undefined;

  // 2. Consultar o banco de dados para recuperar o perfil de funcionário (tenant_users) e tenant ativos
  const tenantUserRecord = await db.query.tenantUsers.findFirst({
    where: (tu, { eq, and, isNull }) => {
      const conditions = [
        eq(tu.userId, supabaseUser.id),
        eq(tu.isActive, true),
        eq(tu.status, "active"),
        isNull(tu.deletedAt)
      ];
      if (requestedTenantId) {
        conditions.push(eq(tu.tenantId, requestedTenantId));
      }
      return and(...conditions);
    },
    with: {
      tenant: true,
    },
  });

  if (!tenantUserRecord || !tenantUserRecord.tenant?.isActive) {
    // 2.1. Verificar se o usuário possui QUALQUER registro histórico de tenant (desativado ou inativo)
    const anyRecord = await db.query.tenantUsers.findFirst({
      where: (tu, { eq, and, isNull }) =>
        and(eq(tu.userId, supabaseUser.id), isNull(tu.deletedAt))
    });

    if (anyRecord) {
      throw new ForbiddenError("Seu acesso ao sistema foi desativado. Entre em contato com o proprietário da conta ou administrador.");
    }

    // 2.2. Se não possuir nenhum registro, trata-se de um novato legítimo (ex: convite pendente)
    const pathname = request.url.split("?")[0];
    const isAllowedNovatoRoute =
      pathname === "/auth/me" ||
      pathname === "/auth/tenants" ||
      pathname === "/auth/invitations" ||
      pathname.startsWith("/auth/invitations/");

    if (isAllowedNovatoRoute) {
      request.user = {
        authUserId: supabaseUser.id,
        tenantUserId: "",
        tenantId: "",
        tenantName: "",
        role: "novato",
        email: supabaseUser.email,
        name: supabaseUser.user_metadata?.name || supabaseUser.email?.split("@")[0] || "Usuário",
      };
      return;
    }
    
    throw new ForbiddenError("Acesso pendente de ativação de convite.");
  }

  let subStatus = tenantUserRecord.tenant?.subscriptionStatus;
  let subPeriodEnd = tenantUserRecord.tenant?.subscriptionCurrentPeriodEnd;

  // Fallback de resiliência: Se o status estiver nulo mas a conta tem menos de 14 dias de criação, assume trial ativo.
  // Da mesma forma, se estiver em trialing mas subPeriodEnd for nulo, deriva a data a partir de createdAt.
  if (tenantUserRecord.tenant?.createdAt) {
    const createdAtDate = new Date(tenantUserRecord.tenant.createdAt);
    const trialEnd = new Date(createdAtDate.getTime() + 14 * 24 * 60 * 60 * 1000);
    
    if (!subStatus && trialEnd > new Date()) {
      subStatus = "trialing";
      subPeriodEnd = trialEnd.toISOString();
    } else if (subStatus === "trialing" && !subPeriodEnd) {
      subPeriodEnd = trialEnd.toISOString();
    }
  }

  // 3. Montar e injetar o AuthenticatedUser no request
  request.user = {
    authUserId: supabaseUser.id,
    tenantUserId: tenantUserRecord.id,
    tenantId: tenantUserRecord.tenantId!,
    tenantName: tenantUserRecord.tenant?.name || "Restaurante",
    tenantLogoUrl: tenantUserRecord.tenant?.logoUrl,
    pointName: tenantUserRecord.tenant?.pointName || null,
    role: tenantUserRecord.role,
    email: supabaseUser.email,
    phone: tenantUserRecord.phone,
    name: tenantUserRecord.name,
    subscriptionStatus: subStatus,
    subscriptionCurrentPeriodEnd: subPeriodEnd,
    subscriptionPriceId: tenantUserRecord.tenant?.subscriptionPriceId,
    cancelAtPeriodEnd: tenantUserRecord.tenant?.cancelAtPeriodEnd ?? false,
    trialOnboardingShown: tenantUserRecord.tenant?.trialOnboardingShown ?? false,
    loyaltyEnabled: tenantUserRecord.tenant?.loyaltyEnabled ?? true,
    cashbackEnabled: tenantUserRecord.tenant?.cashbackEnabled ?? false,
    pdvEnabled: tenantUserRecord.tenant?.pdvEnabled ?? false,
    defaultServiceFeeBps: tenantUserRecord.tenant?.defaultServiceFeeBps ?? 1000,
    pastDueSince: tenantUserRecord.tenant?.pastDueSince ?? null,
    maxDiscountBps: tenantUserRecord.maxDiscountBps ?? 0,
    hasPin: Boolean(tenantUserRecord.pinHash),
  };

  // 4. Suporte a troca rápida de operador no terminal via X-Operator-Token (P1-08-BE)
  const rawOperatorTokenHeader = request.headers["x-operator-token"];
  const rawOperatorToken =
    typeof rawOperatorTokenHeader === "string" ? rawOperatorTokenHeader.trim() : "";

  if (rawOperatorToken) {
    const payload = verifyOperatorToken(rawOperatorToken, request.user.tenantId);
    if (!payload) {
      throw new AppError(
        "Sessão do operador expirada. Informe o PIN novamente.",
        401,
        "OPERATOR_TOKEN_EXPIRED"
      );
    }

    const [operatorRow] = await db
      .select({
        id: tenantUsers.id,
        role: tenantUsers.role,
        name: tenantUsers.name,
        maxDiscountBps: tenantUsers.maxDiscountBps,
        pinHash: tenantUsers.pinHash,
      })
      .from(tenantUsers)
      .where(
        and(
          eq(tenantUsers.id, payload.tenantUserId),
          eq(tenantUsers.tenantId, request.user.tenantId),
          eq(tenantUsers.isActive, true),
          eq(tenantUsers.status, "active"),
          isNull(tenantUsers.deletedAt)
        )
      )
      .limit(1);

    if (!operatorRow) {
      throw new AppError(
        "Sessão do operador expirada. Informe o PIN novamente.",
        401,
        "OPERATOR_TOKEN_EXPIRED"
      );
    }

    request.user.tenantUserId = operatorRow.id;
    request.user.role = operatorRow.role;
    request.user.name = operatorRow.name;
    request.user.maxDiscountBps = operatorRow.maxDiscountBps ?? 0;
    request.user.hasPin = Boolean(operatorRow.pinHash);
  }
}
