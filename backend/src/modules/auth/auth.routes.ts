import { FastifyInstance } from "fastify";
import { requireAuth } from "../../shared/security/require-auth.js";
import { successResponse } from "../../shared/http/response.js";
import { z } from "zod";
import { AppError } from "../../shared/errors/app-error.js";
import { supabaseAuthGateway } from "../../infra/auth/supabase-auth.gateway.js";
import { planLimitService } from "../billing/plan-limit.service.js";
import { db } from "../../infra/database/db.js";
import { auditLogs } from "../../infra/database/schema.js";

export async function authRoutes(app: FastifyInstance) {
  // Rota para obter os dados do usuário autenticado
  app.get(
    "/me",
    {
      preHandler: [requireAuth],
    },
    async (request, reply) => {
      // O request.user é populado pelo requireAuth
      const user = request.user!;

      // Se for admin, garante a criação do Customer ID no Stripe de forma assíncrona
      if (user.role === "admin" && user.tenantId) {
        import("../billing/stripe.service.js")
          .then(({ stripeService }) => {
            stripeService.getOrCreateCustomer(user.tenantId).catch((err) => {
              console.error("[Stripe] Erro ao criar/obter Customer ID no background:", err);
            });
          })
          .catch((err) => {
            console.error("[Stripe] Falha ao importar stripe.service:", err);
          });
      }

      let planLimits = null;
      let usage = { operators: 0, customers: 0 };
      if (user.tenantId) {
        try {
          planLimits = await planLimitService.getTenantLimits(user.tenantId);
          usage = await planLimitService.getTenantUsage(user.tenantId);
        } catch (err) {
          // Ignora erro se for um tenant ainda não criado
        }
      }

      // Retorna os dados mapeados para o que o frontend espera (UsuarioPerfil)
      return successResponse({
        id: user.tenantUserId,
        user_id: user.authUserId,
        nome: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        tenant_id: user.tenantId,
        tenant_name: user.tenantName,
        tenant_logo_url: user.tenantLogoUrl,
        point_name: user.pointName || null,
        subscription_status: user.subscriptionStatus,
        subscription_current_period_end: user.subscriptionCurrentPeriodEnd,
        subscription_price_id: user.subscriptionPriceId,
        cancel_at_period_end: user.cancelAtPeriodEnd ?? false,
        plan_name: planLimits?.name || "Trial",
        allow_custom_regulation: planLimits?.allowCustomRegulation ?? false,
        trial_onboarding_shown: user.trialOnboardingShown ?? false,
        loyalty_enabled: user.loyaltyEnabled ?? true,
        cashback_enabled: user.cashbackEnabled ?? false,
        pdv_enabled: user.pdvEnabled ?? false,
        default_service_fee_bps: user.defaultServiceFeeBps ?? 1000,
        past_due_since: user.pastDueSince ?? null,
        max_discount_bps: user.maxDiscountBps ?? 0,
        has_pin: user.hasPin ?? false,
        usage: {
          operators: usage.operators,
          max_operators: planLimits?.maxOperators ?? 2,
          customers: usage.customers,
          max_customers: planLimits?.maxCustomers ?? 200,
        },
      });
    }
  );

  // Rota para alterar a própria senha
  app.post(
    "/change-password",
    {
      preHandler: [requireAuth],
    },
    async (request, reply) => {
      const user = request.user!;
      if (!user.email) {
        throw new AppError("Usuário não possui e-mail cadastrado para redefinir senha.");
      }

      const bodySchema = z.object({
        currentPassword: z.string().min(1, "Senha atual é obrigatória"),
        newPassword: z.string().min(6, "A nova senha deve ter pelo menos 6 caracteres"),
      });

      const { currentPassword, newPassword } = bodySchema.parse(request.body);

      // 1. Verifica se a senha atual está correta usando login temporário
      const isPasswordValid = await supabaseAuthGateway.verifyPassword(user.email, currentPassword);
      if (!isPasswordValid) {
        throw new AppError("A senha atual informada está incorreta.");
      }

      // 2. Atualiza a senha usando privilégios de admin
      await supabaseAuthGateway.updatePassword(user.authUserId, newPassword);

      // 3. Registra ação na auditoria
      await db.insert(auditLogs).values({
        tenantId: user.tenantId,
        operatorId: user.tenantUserId,
        action: "UPDATE_PASSWORD",
        entityType: "USER",
        entityId: user.tenantUserId,
        metadata: JSON.stringify({ email: user.email }),
        status: "SUCESSO",
      });

      return successResponse({ message: "Senha alterada com sucesso." });
    }
  );

  // Rota para atualizar o próprio perfil (nome e telefone)
  app.put(
    "/profile",
    {
      preHandler: [requireAuth],
    },
    async (request, reply) => {
      const user = request.user!;

      const bodySchema = z.object({
        name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres"),
        phone: z.string().optional(),
      });

      const { name, phone } = bodySchema.parse(request.body);

      // Atualiza o registro do tenant_users atual
      const { eq } = await import("drizzle-orm");
      const { tenantUsers } = await import("../../infra/database/schema.js");
      
      await db.update(tenantUsers)
        .set({ name, phone, updatedAt: new Date().toISOString() })
        .where(eq(tenantUsers.id, user.tenantUserId));

      // Registra ação na auditoria
      await db.insert(auditLogs).values({
        tenantId: user.tenantId,
        operatorId: user.tenantUserId,
        action: "UPDATE_USER",
        entityType: "USER",
        entityId: user.tenantUserId,
        metadata: JSON.stringify({ oldName: user.name, newName: name }),
        status: "SUCESSO",
      });

      return successResponse({ message: "Perfil atualizado com sucesso." });
    }
  );

  app.get(
    "/tenants",
    {
      preHandler: [requireAuth],
    },
    async (request, reply) => {
      const user = request.user!;
      const { isNull, eq, and } = await import("drizzle-orm");
      
      const userTenants = await db.query.tenantUsers.findMany({
        where: (tu, { eq, and, isNull }) =>
          and(
            eq(tu.userId, user.authUserId),
            eq(tu.isActive, true),
            eq(tu.status, "active"),
            isNull(tu.deletedAt)
          ),
        with: {
          tenant: true,
        },
      });

      return successResponse(userTenants.map(ut => ({
        tenantUserId: ut.id,
        tenantId: ut.tenantId,
        tenantName: ut.tenant?.name,
        tenantLogoUrl: ut.tenant?.logoUrl,
        role: ut.role,
      })));
    }
  );

  app.get(
    "/invitations",
    {
      preHandler: [requireAuth],
    },
    async (request, _reply) => {
      const user = request.user!;
      const { eq, and, sql } = await import("drizzle-orm");
      const { invitations } = await import("../../infra/database/schema.js");

      const pendingInvitations = await db.query.invitations.findMany({
        where: and(
          sql`lower(${invitations.email}) = lower(${user.email!})`,
          eq(invitations.status, "pending")
        ),
        with: {
          tenant: true,
        },
      });

      const now = new Date();
      return successResponse(
        pendingInvitations
          .filter((inv) => new Date(inv.expiresAt) >= now)
          .map(inv => ({
            id: inv.token, // we return token as ID to the frontend
            tenantName: inv.tenant?.name,
            tenantLogoUrl: inv.tenant?.logoUrl,
            role: inv.role,
            createdAt: inv.createdAt,
          }))
      );
    }
  );

  app.post(
    "/invitations/:token/accept",
    {
      preHandler: [requireAuth],
    },
    async (request, _reply) => {
      const user = request.user!;
      const { token } = z.object({ token: z.string().uuid("Token de convite inválido.") }).parse(request.params);
      const { eq, and, isNull, sql } = await import("drizzle-orm");
      const { invitations, tenantUsers } = await import("../../infra/database/schema.js");

      await db.transaction(async (tx) => {
        const invite = await tx.query.invitations.findFirst({
          where: and(
            eq(invitations.token, token),
            sql`lower(${invitations.email}) = lower(${user.email!})`,
            eq(invitations.status, "pending")
          )
        });

        if (!invite) {
          throw new AppError("Convite não encontrado, expirado ou não pertence a este e-mail.", 404);
        }

        if (new Date(invite.expiresAt) < new Date()) {
          await tx.update(invitations)
            .set({ status: "expired", updatedAt: new Date().toISOString() })
            .where(eq(invitations.id, invite.id));
          throw new AppError("Este convite expirou.", 400);
        }

        // Check if user is already in the tenant
        const existing = await tx.query.tenantUsers.findFirst({
          where: and(
            eq(tenantUsers.tenantId, invite.tenantId!),
            eq(tenantUsers.userId, user.authUserId),
            isNull(tenantUsers.deletedAt)
          )
        });

        if (!existing) {
          const { OPERATIONAL_ROLES } = await import("../../shared/security/roles.js");
          if (OPERATIONAL_ROLES.includes(invite.role)) {
            await planLimitService.checkOperatorLimit(invite.tenantId!, tx);
          }

          // Create user in tenant
          await tx.insert(tenantUsers).values({
            tenantId: invite.tenantId!,
            userId: user.authUserId,
            name: user.name,
            role: invite.role,
            isActive: true,
            status: "active",
          });
        }

        // Mark invite as accepted
        await tx.update(invitations)
          .set({
            status: "accepted",
            updatedAt: new Date().toISOString()
          })
          .where(eq(invitations.id, invite.id));

        await tx.insert(auditLogs).values({
          tenantId: invite.tenantId!,
          operatorId: user.tenantUserId || user.authUserId,
          action: "ACTIVATE_USER",
          entityType: "USER",
          entityId: user.authUserId,
          metadata: JSON.stringify({ email: user.email, source: "invitation" }),
          status: "SUCESSO",
        });
      });

      return successResponse({ message: "Convite aceito com sucesso." });
    }
  );

  app.post(
    "/invitations/:token/decline",
    {
      preHandler: [requireAuth],
    },
    async (request, _reply) => {
      const user = request.user!;
      const { token } = z.object({ token: z.string().uuid("Token de convite inválido.") }).parse(request.params);
      const { eq, and, sql } = await import("drizzle-orm");
      const { invitations } = await import("../../infra/database/schema.js");

      const invite = await db.query.invitations.findFirst({
        where: and(
          eq(invitations.token, token),
          sql`lower(${invitations.email}) = lower(${user.email!})`,
          eq(invitations.status, "pending")
        )
      });

      if (!invite) {
        throw new AppError("Convite não encontrado ou já processado.", 404);
      }

      await db.update(invitations)
        .set({
          status: "revoked",
          updatedAt: new Date().toISOString()
        })
        .where(eq(invitations.id, invite.id));

      return successResponse({ message: "Convite recusado com sucesso." });
    }
  );

  app.get(
    "/invitations/public/:token",
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: "1 minute",
        },
      },
    },
    async (request, _reply) => {
      const { token } = z.object({ token: z.string().uuid("Token de convite inválido.") }).parse(request.params);
      const { eq, and } = await import("drizzle-orm");
      const { invitations } = await import("../../infra/database/schema.js");

      const invite = await db.query.invitations.findFirst({
        where: and(
          eq(invitations.token, token),
          eq(invitations.status, "pending")
        ),
        with: {
          tenant: true,
        }
      });

      if (!invite) {
        throw new AppError("Convite não encontrado ou já expirado.", 404);
      }

      if (new Date(invite.expiresAt) < new Date()) {
        await db.update(invitations)
          .set({ status: "expired" })
          .where(eq(invitations.id, invite.id));
        throw new AppError("Este convite expirou.", 400);
      }

      return successResponse({
        email: invite.email,
        role: invite.role,
        tenantName: invite.tenant?.name,
        tenantLogoUrl: invite.tenant?.logoUrl,
      });
    }
  );

  // Rota para o próprio usuário autenticado definir/atualizar seu PIN (4-6 dígitos)
  app.put(
    "/pin",
    {
      preHandler: [requireAuth],
    },
    async (request, _reply) => {
      const user = request.user!;
      if (!user.tenantUserId || !user.tenantId) {
        throw new AppError("Usuário não vinculado a um estabelecimento.", 403);
      }

      const bodySchema = z.object({
        pin: z.string().regex(/^\d{4,6}$/, "O PIN deve conter entre 4 e 6 dígitos numéricos."),
        currentPin: z
          .string()
          .regex(/^\d{4,6}$/, "O PIN atual deve conter entre 4 e 6 dígitos numéricos.")
          .optional(),
      });

      const { pin, currentPin } = bodySchema.parse(request.body);
      const {
        assertStrongPin,
        assertPinUniqueInTenant,
        hashPinAsync,
        verifyPinAsync,
      } = await import("../../shared/security/pin.js");
      const { eq, and } = await import("drizzle-orm");
      const { tenantUsers } = await import("../../infra/database/schema.js");

      assertStrongPin(pin);

      if (currentPin !== undefined) {
        const [existingUser] = await db
          .select({ pinHash: tenantUsers.pinHash })
          .from(tenantUsers)
          .where(and(eq(tenantUsers.id, user.tenantUserId), eq(tenantUsers.tenantId, user.tenantId)))
          .limit(1);

        if (existingUser?.pinHash) {
          const validCurrent = await verifyPinAsync(currentPin, existingUser.pinHash);
          if (!validCurrent) {
            throw new AppError("PIN atual incorreto.", 403, "INVALID_CURRENT_PIN");
          }
        }
      }

      await assertPinUniqueInTenant(user.tenantId, pin, user.tenantUserId);

      const pinHash = await hashPinAsync(pin);

      await db
        .update(tenantUsers)
        .set({ pinHash, updatedAt: new Date().toISOString() })
        .where(and(eq(tenantUsers.id, user.tenantUserId), eq(tenantUsers.tenantId, user.tenantId)));

      await db.insert(auditLogs).values({
        tenantId: user.tenantId,
        operatorId: user.tenantUserId,
        action: "UPDATE_USER_PIN",
        entityType: "USER",
        entityId: user.tenantUserId,
        metadata: JSON.stringify({ selfUpdate: true }),
        status: "SUCESSO",
      });

      return successResponse({ hasPin: true }, "PIN atualizado com sucesso.");
    }
  );

  // Rota para validar PIN de operador (desbloqueio rápido de terminal PDV)
  app.post(
    "/verify-pin",
    {
      preHandler: [requireAuth],
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "1 minute",
        },
      },
    },
    async (request, _reply) => {
      const user = request.user!;
      if (!user.tenantId) {
        throw new AppError("Usuário não vinculado a um estabelecimento.", 403);
      }

      const bodySchema = z.object({
        pin: z.string().regex(/^\d{4,6}$/, "O PIN deve conter entre 4 e 6 dígitos numéricos."),
        staffUserId: z.string().uuid("ID do colaborador inválido.").optional(),
      });

      const { pin, staffUserId } = bodySchema.parse(request.body);
      const { verifyOperatorPin } = await import("../../shared/security/pin.js");
      const { signOperatorToken } = await import("../../shared/security/operator-token.js");
      const operator = await verifyOperatorPin(user.tenantId, pin, undefined, staffUserId);
      const operatorToken = signOperatorToken({
        tenantId: user.tenantId,
        tenantUserId: operator.id,
        role: operator.role,
        maxDiscountBps: operator.maxDiscountBps,
        name: operator.name,
      });

      return successResponse({
        operator: {
          id: operator.id,
          name: operator.name,
          role: operator.role,
          maxDiscountBps: operator.maxDiscountBps,
        },
        operatorToken,
      });
    }
  );
}
