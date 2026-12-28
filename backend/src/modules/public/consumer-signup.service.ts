import { and, asc, desc, eq, gt, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { supabaseAuthGateway } from "../../infra/auth/supabase-auth.gateway.js";
import { db } from "../../infra/database/db.js";
import {
  consumerProfiles,
  consumerSignupRequests,
  customers,
  tenants,
} from "../../infra/database/schema.js";
import { EmailService } from "../../infra/email/email.service.js";
import { logAuditEvent } from "../../shared/audit.service.js";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "../../shared/errors/app-error.js";
import { validateAndCleanCPF } from "../../shared/validators/cpf.js";
import { generateNumericOtp, hashOtpCode, maskEmail, verifyOtpHash } from "../captacao/otp.utils.js";

const EMAIL_CODE_MINUTES = 15;
const EMAIL_RESEND_COOLDOWN_SECONDS = 60;
const EMAIL_MAX_PER_HOUR = 5;
const REQUEST_DAYS_AFTER_EMAIL = 7;
const MAX_ATTEMPTS = 5;

const ACCOUNT_EXISTS = "Já existe uma conta vinculada a este CPF.";

type SignupRequest = typeof consumerSignupRequests.$inferSelect;

type SignupStep =
  | { status: "EMAIL_PENDING" }
  | { status: "COUNTER_CONFIRMATION_REQUIRED"; tenantName: string }
  | { status: "READY" };

function cleanCpf(cpf: string): string {
  const result = validateAndCleanCPF(cpf);
  if (!result.isValid) {
    throw new AppError(result.error || "CPF inválido.", 400, "VALIDATION_ERROR");
  }
  return result.cleaned;
}

/**
 * Loja que pode confirmar o dono do CPF: a mais antiga ainda ativa no histórico dele.
 * Aceitar qualquer loja permitiria abrir um restaurante de teste, cadastrar o CPF da vítima e confirmar a si mesmo.
 */
async function findConfirmingTenant(consumerProfileId: string) {
  const links = await db
    .select({ tenantId: tenants.id, tenantName: tenants.name, isActive: tenants.isActive })
    .from(customers)
    .innerJoin(tenants, eq(customers.tenantId, tenants.id))
    .where(and(eq(customers.consumerProfileId, consumerProfileId), isNull(customers.deletedAt)))
    .orderBy(asc(customers.createdAt), asc(customers.id));

  return { hasHistory: links.length > 0, tenant: links.find((link) => link.isActive) ?? null };
}

export class ConsumerSignupService {
  async requestCode(input: {
    name: string;
    cpf: string;
    email: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const document = cleanCpf(input.cpf);
    const email = input.email.trim().toLowerCase();
    const now = Date.now();

    // Pedidos vencidos não servem para nada e guardam CPF e e-mail
    await db
      .delete(consumerSignupRequests)
      .where(lt(consumerSignupRequests.expiresAt, new Date(now - 24 * 60 * 60 * 1000).toISOString()));

    const recent = await db
      .select({ createdAt: consumerSignupRequests.createdAt })
      .from(consumerSignupRequests)
      .where(
        and(
          eq(consumerSignupRequests.email, email),
          gte(consumerSignupRequests.createdAt, new Date(now - 60 * 60 * 1000).toISOString())
        )
      )
      .orderBy(desc(consumerSignupRequests.createdAt));

    if (recent.length >= EMAIL_MAX_PER_HOUR) {
      throw new AppError("Muitos códigos pedidos em 1 hora. Tente novamente mais tarde.", 429);
    }
    if (recent[0] && now - new Date(recent[0].createdAt).getTime() < EMAIL_RESEND_COOLDOWN_SECONDS * 1000) {
      throw new AppError(
        `Aguarde ${EMAIL_RESEND_COOLDOWN_SECONDS} segundos antes de pedir um novo código.`,
        429
      );
    }

    // A situação do CPF só é revelada depois que o e-mail for provado.
    const id = crypto.randomUUID();
    const code = generateNumericOtp(6);
    await db.insert(consumerSignupRequests).values({
      id,
      document,
      name: input.name.trim(),
      email,
      emailCodeHash: hashOtpCode(code, id, email),
      consentIp: input.ipAddress || null,
      consentUserAgent: input.userAgent || null,
      expiresAt: new Date(now + EMAIL_CODE_MINUTES * 60 * 1000).toISOString(),
    });

    const sent = await EmailService.getInstance().sendOtpEmail(email, "Pontus", code, EMAIL_CODE_MINUTES);
    if (!sent) {
      await db.delete(consumerSignupRequests).where(eq(consumerSignupRequests.id, id));
      throw new AppError("Não foi possível enviar o código agora. Tente novamente em instantes.", 502);
    }

    return { requestId: id, maskedEmail: maskEmail(email), expiresInSeconds: EMAIL_CODE_MINUTES * 60 };
  }

  async verifyEmail(input: { requestId: string; code: string }) {
    const counterCode = generateNumericOtp(6);

    const result = await db.transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(consumerSignupRequests)
        .where(eq(consumerSignupRequests.id, input.requestId))
        .for("update");
      this.assertUsable(request);

      if (request.emailVerifiedAt) {
        throw new AppError("Este e-mail já foi confirmado.", 400);
      }
      if (request.emailAttempts >= MAX_ATTEMPTS) {
        throw new AppError("Número máximo de tentativas excedido. Peça um novo código.", 400);
      }
      if (!verifyOtpHash(input.code, request.id, request.email, request.emailCodeHash)) {
        const attempts = request.emailAttempts + 1;
        await tx
          .update(consumerSignupRequests)
          .set({ emailAttempts: attempts })
          .where(eq(consumerSignupRequests.id, request.id));
        return { request: null, remaining: MAX_ATTEMPTS - attempts };
      }

      const [verified] = await tx
        .update(consumerSignupRequests)
        .set({
          emailVerifiedAt: new Date().toISOString(),
          counterCodeHash: hashOtpCode(counterCode, request.id, request.email),
          expiresAt: new Date(Date.now() + REQUEST_DAYS_AFTER_EMAIL * 24 * 60 * 60 * 1000).toISOString(),
        })
        .where(eq(consumerSignupRequests.id, request.id))
        .returning();
      return { request: verified, remaining: 0 };
    });

    if (!result.request) {
      throw new AppError(`Código incorreto. Você ainda tem ${result.remaining} tentativa(s).`, 400);
    }

    const step = await this.resolveStep(result.request);
    return step.status === "COUNTER_CONFIRMATION_REQUIRED" ? { ...step, counterCode } : step;
  }

  async getStatus(requestId: string): Promise<SignupStep> {
    return this.resolveStep(await this.loadRequest(requestId));
  }

  async complete(input: { requestId: string; password: string }) {
    const request = await this.loadRequest(input.requestId);
    const step = await this.resolveStep(request);
    if (step.status === "EMAIL_PENDING") {
      throw new ForbiddenError("Confirme o código enviado ao seu e-mail antes de criar a senha.");
    }
    if (step.status === "COUNTER_CONFIRMATION_REQUIRED") {
      throw new ForbiddenError(`Confirme seu acesso no caixa de ${step.tenantName} antes de criar a senha.`);
    }

    // Sem CPF nos metadados: o vínculo é feito aqui, nunca pelo gatilho de auth.users.
    const { data, error } = await supabaseAuthGateway.admin.createUser({
      email: request.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { name: request.name },
    });
    if (error || !data.user) {
      if (/already (been )?registered|already exists/i.test(error?.message ?? "")) {
        throw new ConflictError("O e-mail informado já está em uso.");
      }
      throw error ?? new Error("Supabase não devolveu o usuário criado.");
    }

    const authUserId = data.user.id;
    try {
      await this.linkProfile(request.id, authUserId);
    } catch (err) {
      await supabaseAuthGateway.admin.deleteUser(authUserId).catch(() => {});
      if ((err as { code?: string }).code === "23505") {
        throw new ConflictError(ACCOUNT_EXISTS);
      }
      throw err;
    }

    try {
      return await supabaseAuthGateway.signIn(request.email, input.password);
    } catch {
      throw new AppError("Conta criada. Entre com seu e-mail e senha na aba Entrar.", 502);
    }
  }

  /**
   * Caixa: o operador confere a identidade do cliente e digita o código que aparece na tela dele.
   */
  async confirmAtCounter(input: {
    tenantId: string;
    operatorId?: string;
    document: string;
    code: string;
    ipAddress?: string;
  }) {
    const document = cleanCpf(input.document);

    const [customer] = await db
      .select({ id: customers.id, profileId: consumerProfiles.id, name: consumerProfiles.name })
      .from(customers)
      .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
      .where(
        and(
          eq(customers.tenantId, input.tenantId),
          eq(consumerProfiles.document, document),
          isNull(customers.deletedAt)
        )
      )
      .limit(1);
    if (!customer) {
      throw new NotFoundError("Este CPF não é cliente deste estabelecimento.");
    }

    const { tenant } = await findConfirmingTenant(customer.profileId);
    if (tenant?.tenantId !== input.tenantId) {
      throw new ForbiddenError(
        "Este acesso precisa ser confirmado em outro estabelecimento, indicado na tela do cliente."
      );
    }

    const confirmed = await db.transaction(async (tx) => {
      const pending = await tx
        .select()
        .from(consumerSignupRequests)
        .where(
          and(
            eq(consumerSignupRequests.document, document),
            isNotNull(consumerSignupRequests.emailVerifiedAt),
            isNull(consumerSignupRequests.counterConfirmedAt),
            isNull(consumerSignupRequests.consumedAt),
            gt(consumerSignupRequests.expiresAt, new Date().toISOString()),
            lt(consumerSignupRequests.counterAttempts, MAX_ATTEMPTS)
          )
        )
        .orderBy(asc(consumerSignupRequests.id))
        .for("update");

      if (pending.length === 0) {
        throw new NotFoundError("Nenhum pedido de acesso pendente para este CPF. Peça ao cliente para gerar um novo código.");
      }

      const matches = pending.filter(
        (r) => r.counterCodeHash && verifyOtpHash(input.code, r.id, r.email, r.counterCodeHash)
      );
      if (matches.length !== 1) {
        for (const r of pending) {
          await tx
            .update(consumerSignupRequests)
            .set({ counterAttempts: r.counterAttempts + 1 })
            .where(eq(consumerSignupRequests.id, r.id));
        }
        return null;
      }

      await tx
        .update(consumerSignupRequests)
        .set({
          counterConfirmedAt: new Date().toISOString(),
          counterConfirmedTenantId: input.tenantId,
          counterConfirmedBy: input.operatorId || null,
        })
        .where(eq(consumerSignupRequests.id, matches[0].id));
      return matches[0];
    });

    if (!confirmed) {
      throw new AppError("Código incorreto. Confira o código na tela do cliente.", 400);
    }

    const maskedEmail = maskEmail(confirmed.email);
    await logAuditEvent({
      tenantId: input.tenantId,
      operatorId: input.operatorId,
      action: "CONFIRM_CONSUMER_ACCESS",
      entityType: "CUSTOMER",
      entityId: String(customer.id),
      metadata: { clienteId: customer.id, clienteCpf: document, email: maskedEmail },
      ipAddress: input.ipAddress,
    });

    return { nome: customer.name, maskedEmail };
  }

  private assertUsable(request: SignupRequest | undefined): asserts request is SignupRequest {
    if (!request || request.consumedAt || new Date(request.expiresAt).getTime() <= Date.now()) {
      throw new NotFoundError("Pedido de cadastro expirado. Comece novamente.");
    }
  }

  private async loadRequest(requestId: string): Promise<SignupRequest> {
    const [request] = await db
      .select()
      .from(consumerSignupRequests)
      .where(eq(consumerSignupRequests.id, requestId))
      .limit(1);
    this.assertUsable(request);
    return request;
  }

  private async resolveStep(request: SignupRequest): Promise<SignupStep> {
    if (!request.emailVerifiedAt) return { status: "EMAIL_PENDING" };

    const [profile] = await db
      .select()
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, request.document))
      .limit(1);
    if (!profile) return { status: "READY" };

    if (profile.authUserId) {
      const { data, error } = await supabaseAuthGateway.admin.getUserById(profile.authUserId);
      if (data?.user) throw new ConflictError(ACCOUNT_EXISTS);
      // Só trata como órfão se o Supabase disser que o usuário não existe; falha de rede não libera a conta.
      if (error && error.status !== 404) {
        throw new AppError("Não foi possível validar o cadastro agora. Tente novamente.", 503);
      }
    }

    if (request.counterConfirmedAt) return { status: "READY" };

    const { hasHistory, tenant } = await findConfirmingTenant(profile.id);
    if (tenant) return { status: "COUNTER_CONFIRMATION_REQUIRED", tenantName: tenant.tenantName };
    if (hasHistory) {
      throw new ConflictError("Não há loja ativa para confirmar este CPF. Entre em contato com o suporte.");
    }
    if (profile.contactEmail && profile.emailVerifiedAt && profile.contactEmail.toLowerCase() !== request.email) {
      throw new ConflictError(
        "Este CPF já possui um e-mail verificado cadastrado. Utilize o mesmo e-mail para criar sua senha ou entre em contato com o suporte."
      );
    }
    return { status: "READY" };
  }

  private async linkProfile(requestId: string, authUserId: string) {
    // A situação pode ter mudado desde resolveStep: confere de novo com as linhas travadas.
    await db.transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(consumerSignupRequests)
        .where(eq(consumerSignupRequests.id, requestId))
        .for("update");
      this.assertUsable(request);

      const [profile] = await tx
        .select()
        .from(consumerProfiles)
        .where(eq(consumerProfiles.document, request.document))
        .for("update");

      const nowIso = new Date().toISOString();
      const values = {
        authUserId,
        contactEmail: request.email,
        emailVerifiedAt: request.emailVerifiedAt,
        emailOptIn: true,
        lgpdConsent: true,
        consentDate: request.createdAt,
        consentIp: request.consentIp,
        consentUserAgent: request.consentUserAgent,
        updatedAt: nowIso,
      };

      if (!profile) {
        await tx.insert(consumerProfiles).values({ ...values, document: request.document, name: request.name });
      } else {
        if (profile.authUserId) {
          const { data, error } = await supabaseAuthGateway.admin.getUserById(profile.authUserId);
          if (data?.user || (error && error.status !== 404)) throw new ConflictError(ACCOUNT_EXISTS);
        }
        if (!request.counterConfirmedAt) {
          const [link] = await tx
            .select({ id: customers.id })
            .from(customers)
            .where(eq(customers.consumerProfileId, profile.id))
            .limit(1);
          if (link) throw new ConflictError("Este CPF passou a ter histórico em uma loja. Comece o cadastro novamente.");
        }
        await tx
          .update(consumerProfiles)
          .set({ ...values, name: sql`COALESCE(${consumerProfiles.name}, ${request.name})` })
          .where(eq(consumerProfiles.id, profile.id));
      }

      await tx
        .update(consumerSignupRequests)
        .set({ consumedAt: nowIso })
        .where(eq(consumerSignupRequests.id, request.id));
    });
  }
}

export const consumerSignupService = new ConsumerSignupService();
