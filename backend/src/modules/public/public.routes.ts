import { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "../../infra/database/db.js";
import { consumerProfiles, tenants, customers, rewards, tenantBonusSettings, tenantCashbackSettings } from "../../infra/database/schema.js";
import { eq, sql, and, desc, isNull } from "drizzle-orm";
import { successResponse, errorResponse } from "../../shared/http/response.js";
import { supabaseAuthGateway } from "../../infra/auth/supabase-auth.gateway.js";
import { validateAndCleanCPF } from "../../shared/validators/cpf.js";
import { consumerSignupService } from "./consumer-signup.service.js";
import { connectionKey } from "../../shared/http/client-ip.js";

const signupRequestSchema = z.object({
  name: z.string().trim().min(3).max(255),
  cpf: z.string().min(11).max(20),
  email: z.string().trim().email().max(255),
  termsConsent: z.literal(true),
});
const signupStatusSchema = z.object({ requestId: z.string().uuid() });
const signupVerifySchema = signupStatusSchema.extend({ code: z.string().trim().regex(/^\d{6}$/) });
const signupCompleteSchema = signupStatusSchema.extend({ password: z.string().min(6) });

export async function publicRoutes(app: FastifyInstance) {
  app.get("/tenants/:slug", async (request, reply) => {
    const paramsSchema = z.object({
      slug: z.string().min(1),
    });

    const parsedParams = paramsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return reply.status(400).send(errorResponse("Slug inválido.", "VALIDATION_ERROR"));
    }

    const { slug } = parsedParams.data;

    try {
      const [tenant] = await db
        .select({
          id: tenants.id,
          name: tenants.name,
          tradingName: tenants.tradingName,
          logoUrl: tenants.logoUrl,
          pointName: tenants.pointName,
          loyaltyEnabled: tenants.loyaltyEnabled,
          cashbackEnabled: tenants.cashbackEnabled,
          isActive: tenants.isActive,
        })
        .from(tenants)
        .where(eq(tenants.slug, slug))
        .limit(1);

      if (!tenant) {
        return reply.status(404).send(errorResponse("Estabelecimento não encontrado.", "NOT_FOUND"));
      }

      if (!tenant.isActive) {
        return reply.status(403).send(errorResponse("Estabelecimento inativo.", "FORBIDDEN"));
      }

      return successResponse(tenant);
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send(errorResponse("Erro interno ao buscar estabelecimento.", "INTERNAL_ERROR"));
    }
  });

  /**
   * Saldo sem senha, só da loja em que a pessoa está. Não diz de quem é o CPF: quem não é cliente recebe a mesma
   * resposta de quem está sem saldo, depois das mesmas consultas ao banco. Ver as outras lojas exige login.
   */
  app.get("/tenants/:slug/quick-check/:cpf", {
    config: {
      rateLimit: {
        max: 30,
        timeWindow: "10 minutes",
        keyGenerator: (request: FastifyRequest) => `saldo-por-cpf:${connectionKey(request.ip)}`,
      },
    },
  }, async (request, reply) => {
    const paramsSchema = z.object({
      slug: z.string().min(1),
      cpf: z.string().min(1),
    });

    const parsedParams = paramsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return reply.status(400).send(errorResponse("Parâmetros inválidos.", "VALIDATION_ERROR"));
    }

    const { slug } = parsedParams.data;
    const cpfValidation = validateAndCleanCPF(parsedParams.data.cpf);
    if (!cpfValidation.isValid) {
      return reply.status(400).send(errorResponse(cpfValidation.error || "CPF inválido.", "VALIDATION_ERROR"));
    }

    const document = cpfValidation.cleaned;

    try {
      const [tenant] = await db
        .select({
          id: tenants.id,
          name: tenants.name,
          logoUrl: tenants.logoUrl,
          pointName: tenants.pointName,
          loyaltyEnabled: tenants.loyaltyEnabled,
          cashbackEnabled: tenants.cashbackEnabled,
          isActive: tenants.isActive,
        })
        .from(tenants)
        .where(eq(tenants.slug, slug))
        .limit(1);

      if (!tenant) {
        return reply.status(404).send(errorResponse("Estabelecimento não encontrado.", "NOT_FOUND"));
      }

      if (!tenant.isActive) {
        return reply.status(403).send(errorResponse("Estabelecimento inativo.", "FORBIDDEN"));
      }

      const [customer] = await db
        .select({ id: customers.id })
        .from(customers)
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .where(
          and(
            eq(consumerProfiles.document, document),
            eq(customers.tenantId, tenant.id),
            isNull(customers.deletedAt)
          )
        )
        .limit(1);
      const customerId = customer?.id ?? null;

      const activeRewards = await db
        .select({
          id: rewards.id,
          name: rewards.name,
          description: rewards.description,
          imageUrl: rewards.imageUrl,
          pointsCost: rewards.pointsCost
        })
        .from(rewards)
        .where(
          and(
            eq(rewards.tenantId, tenant.id),
            eq(rewards.isActive, true),
            sql`deleted_at IS NULL`
          )
        )
        .orderBy(desc(rewards.createdAt));

      const nowAt = new Date().toISOString();
      const { rows: rowsDisponiveis } = await db.execute<{ pontos_disponiveis: number }>(sql`
        SELECT 
          COALESCE(SUM(CASE
            WHEN available_at <= ${nowAt}::timestamptz AND expires_at > ${nowAt}::timestamptz
            THEN remaining_points
            ELSE 0
          END), 0)::int AS pontos_disponiveis
        FROM transactions
        WHERE customer_id = ${customerId}
          AND tenant_id = ${tenant.id}
      `);
      const pontos_disponiveis = rowsDisponiveis[0]?.pontos_disponiveis || 0;

      const [[bonusSettingsRow], cashbackBalancesRes, [cashbackSettingsRow]] = await Promise.all([
        db
          .select()
          .from(tenantBonusSettings)
          .where(eq(tenantBonusSettings.tenantId, tenant.id))
          .limit(1),
        db.execute<{
          available_cents: number;
          pending_cents: number;
          expiring_cents: number;
        }>(sql`
          SELECT
            COALESCE(SUM(CASE
              WHEN status = 'active' AND available_at <= ${nowAt}::timestamptz AND expires_at > ${nowAt}::timestamptz
              THEN remaining_cents ELSE 0
            END), 0)::int AS available_cents,
            COALESCE(SUM(CASE
              WHEN status = 'active' AND available_at > ${nowAt}::timestamptz AND expires_at > ${nowAt}::timestamptz
              THEN remaining_cents ELSE 0
            END), 0)::int AS pending_cents,
            COALESCE(SUM(CASE
              WHEN status = 'active'
                   AND available_at <= ${nowAt}::timestamptz
                   AND expires_at > ${nowAt}::timestamptz
                   AND expires_at <= ${nowAt}::timestamptz + INTERVAL '30 days'
              THEN remaining_cents ELSE 0
            END), 0)::int AS expiring_cents
          FROM cashback_lots
          WHERE customer_id = ${customerId}
            AND tenant_id = ${tenant.id}
        `),
        db
          .select({
            rateBps: tenantCashbackSettings.rateBps,
            maxRedemptionPercentBps: tenantCashbackSettings.maxRedemptionPercentBps,
            minRedemptionCents: tenantCashbackSettings.minRedemptionCents,
            expirationDays: tenantCashbackSettings.expirationDays,
          })
          .from(tenantCashbackSettings)
          .where(eq(tenantCashbackSettings.tenantId, tenant.id))
          .limit(1),
      ]);
      const cbRow = cashbackBalancesRes.rows[0];

      return successResponse({
        tenant: {
          name: tenant.name,
          logoUrl: tenant.logoUrl,
          pointName: tenant.pointName || null,
          loyaltyEnabled: tenant.loyaltyEnabled,
          cashbackEnabled: tenant.cashbackEnabled,
        },
        points: pontos_disponiveis,
        cashback: {
          availableCents: Number(cbRow?.available_cents || 0),
          pendingCents: Number(cbRow?.pending_cents || 0),
          expiringCents: Number(cbRow?.expiring_cents || 0),
          rateBps: cashbackSettingsRow?.rateBps ?? 500,
          maxRedemptionPercentBps: cashbackSettingsRow?.maxRedemptionPercentBps ?? 3000,
          minRedemptionCents: cashbackSettingsRow?.minRedemptionCents ?? 100,
          expirationDays: cashbackSettingsRow?.expirationDays ?? 45,
        },
        rewards: activeRewards,
        bonusOffers: bonusSettingsRow
          ? {
              emailCaptureEnabled: Boolean(bonusSettingsRow.emailCaptureEnabled),
              phoneCaptureEnabled: Boolean(bonusSettingsRow.phoneCaptureEnabled),
              emailBonusPoints: bonusSettingsRow.emailCaptureEnabled
                ? bonusSettingsRow.emailCaptureBonusPoints
                : 0,
              phoneBonusPoints: bonusSettingsRow.phoneCaptureEnabled
                ? bonusSettingsRow.phoneCaptureBonusPoints
                : 0,
              reviewBonusPoints: bonusSettingsRow.reviewCaptureEnabled
                ? bonusSettingsRow.reviewCaptureBonusPoints
                : 0,
            }
          : null,
      });
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send(errorResponse("Erro interno ao buscar pontos.", "INTERNAL_ERROR"));
    }
  });

  app.post("/consumer/login", {
    config: {
      rateLimit: {
        max: 10,
        timeWindow: "1 minute",
      },
    },
  }, async (request, reply) => {
    const loginSchema = z.object({
      identifier: z.string().min(1),
      password: z.string().min(1),
    });

    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(errorResponse("Dados inválidos.", "VALIDATION_ERROR"));
    }

    const { identifier, password } = parsed.data;
    let email = identifier;

    // Check if identifier is CPF
    const numericIdentifier = identifier.replace(/\D/g, "");
    if (numericIdentifier.length === 11 || (!identifier.includes("@") && numericIdentifier.length > 0)) {
      const cpfValidation = validateAndCleanCPF(numericIdentifier);
      if (!cpfValidation.isValid) {
        return reply.status(400).send(errorResponse(cpfValidation.error || "CPF inválido.", "VALIDATION_ERROR"));
      }

      try {
        const [profile] = await db
          .select({ authUserId: consumerProfiles.authUserId })
          .from(consumerProfiles)
          .where(eq(consumerProfiles.document, cpfValidation.cleaned))
          .limit(1);

        if (!profile || !profile.authUserId) {
          return reply.status(401).send(errorResponse("E-mail, CPF ou senha inválidos.", "UNAUTHORIZED"));
        }

        // Get email from Supabase Auth Admin
        const { data: { user }, error: adminError } = await supabaseAuthGateway.admin.getUserById(profile.authUserId);
        if (adminError || !user || !user.email) {
          return reply.status(401).send(errorResponse("E-mail, CPF ou senha inválidos.", "UNAUTHORIZED"));
        }
        
        email = user.email;
      } catch (error) {
        request.log.error(error);
        return reply.status(500).send(errorResponse("Erro ao resolver CPF.", "INTERNAL_ERROR"));
      }
    }

    try {
      const data = await supabaseAuthGateway.signIn(email, password);
      return successResponse(data);
    } catch (error: any) {
      // Supabase signIn error
      if (error.message === "Invalid login credentials") {
        return reply.status(401).send(errorResponse("E-mail, CPF ou senha inválidos.", "UNAUTHORIZED"));
      }
      request.log.error(error);
      return reply.status(401).send(errorResponse(error.message || "Credenciais inválidas.", "UNAUTHORIZED"));
    }
  });

  // Cadastro do consumidor em etapas: código por e-mail -> (se o CPF tem histórico) confirmação no caixa -> senha.
  const signupRateLimit = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });

  app.post("/consumer/signup/request-code", signupRateLimit(5), async (request) => {
    const body = signupRequestSchema.parse(request.body);
    return successResponse(
      await consumerSignupService.requestCode({
        name: body.name,
        cpf: body.cpf,
        email: body.email,
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"],
      })
    );
  });

  app.post("/consumer/signup/verify-email", signupRateLimit(10), async (request) => {
    const body = signupVerifySchema.parse(request.body);
    return successResponse(await consumerSignupService.verifyEmail(body));
  });

  app.post("/consumer/signup/status", signupRateLimit(20), async (request) => {
    const { requestId } = signupStatusSchema.parse(request.body);
    return successResponse(await consumerSignupService.getStatus(requestId));
  });

  app.post("/consumer/signup", signupRateLimit(10), async (request) => {
    const body = signupCompleteSchema.parse(request.body);
    return successResponse(await consumerSignupService.complete(body));
  });

  app.post("/consumer/recover-password", {
    config: {
      rateLimit: {
        max: 5,
        timeWindow: "1 minute",
      },
    },
  }, async (request, reply) => {
    const recoverSchema = z.object({
      identifier: z.string().min(1),
    });

    const parsed = recoverSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(errorResponse("Dados inválidos.", "VALIDATION_ERROR"));
    }

    // Resposta única: quem digita um CPF ou e-mail não descobre se há conta, pontos ou qual é o e-mail.
    const { identifier } = parsed.data;
    const isEmail = identifier.includes("@");
    let document = "";
    if (!isEmail) {
      const cpfValidation = validateAndCleanCPF(identifier);
      if (!cpfValidation.isValid) {
        return reply.status(400).send(errorResponse(cpfValidation.error || "CPF inválido.", "VALIDATION_ERROR"));
      }
      document = cpfValidation.cleaned;
    }

    const sendRecoveryLink = async () => {
      let email: string | undefined;
      if (isEmail) {
        // Consulta direta parametrizada em auth.users (evita listUsers() sem paginação)
        const result = await db.execute<{ email: string }>(
          sql`SELECT email FROM auth.users WHERE lower(email) = lower(${identifier.trim()}) LIMIT 1`
        );
        email = result.rows[0]?.email;
      } else {
        const [profile] = await db
          .select({ authUserId: consumerProfiles.authUserId })
          .from(consumerProfiles)
          .where(eq(consumerProfiles.document, document))
          .limit(1);
        if (profile?.authUserId) {
          const { data, error } = await supabaseAuthGateway.admin.getUserById(profile.authUserId);
          if (error && error.status !== 404) throw error;
          email = data?.user?.email;
        }
      }
      if (email) {
        const redirectTo = `${process.env.FRONTEND_URL || "http://localhost:3000"}/alterar-senha`;
        await supabaseAuthGateway.resetPasswordForEmail(email, redirectTo);
      }
    };
    // Sem await: o tempo de resposta também não revela se a conta existe.
    void sendRecoveryLink().catch((error) => request.log.error(error));

    return successResponse({
      status: "SUCCESS_EMAIL_SENT",
      message: "Se houver uma conta com esses dados, enviaremos um link para redefinir a senha.",
    });
  });
}
