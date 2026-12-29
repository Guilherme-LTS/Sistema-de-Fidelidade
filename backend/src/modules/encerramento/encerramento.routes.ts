import { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { supabaseAuthGateway } from "../../infra/auth/supabase-auth.gateway.js";
import { logAuditEvent } from "../../shared/audit.service.js";
import { AppError } from "../../shared/errors/app-error.js";
import { successResponse } from "../../shared/http/response.js";
import { requireAuth } from "../../shared/security/require-auth.js";
import { requireRole } from "../../shared/security/require-role.js";
import { gerarCopia, TIPOS_DE_COPIA } from "./copia-dados.service.js";
import { encerramentoService } from "./encerramento.service.js";
import { connectionKey } from "../../shared/http/client-ip.js";

/** Só o IP conta: a chave global usa cabeçalhos que quem chama pode trocar a cada tentativa. */
const limiteDeSenha = {
  max: 5,
  timeWindow: "1 minute",
  keyGenerator: (request: FastifyRequest) => `senha-encerramento:${connectionKey(request.ip)}`,
};

const autor = (request: FastifyRequest) => ({
  tenantId: request.user!.tenantId,
  operatorId: request.user!.authUserId,
  ipAddress: request.ip,
});

/** Sem requireSubscription, de propósito: quem não paga mais também precisa conseguir sair e levar os dados. */
export async function encerramentoRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requireRole(["admin"]));

  app.get("/", async (request) => successResponse(await encerramentoService.obterResumo(request.user!.tenantId)));

  app.post("/", { config: { rateLimit: limiteDeSenha } }, async (request) => {
    const { currentPassword, confirmName } = z
      .object({
        currentPassword: z.string().min(1, "Digite sua senha para confirmar."),
        confirmName: z.string().min(1, "Digite o nome do estabelecimento."),
      })
      .parse(request.body);

    const { email } = request.user!;
    if (!email || !(await supabaseAuthGateway.verifyPassword(email, currentPassword))) {
      throw new AppError("A senha informada está incorreta. Nada foi alterado.", 400);
    }
    return successResponse(
      await encerramentoService.solicitar({ ...autor(request), confirmName }),
      "Encerramento marcado."
    );
  });

  app.post("/desistir", async (request) => {
    await encerramentoService.desistir(autor(request));
    return successResponse(null, "Encerramento cancelado.");
  });

  app.get("/copia/:tipo", async (request, reply) => {
    const { tipo } = z.object({ tipo: z.enum(TIPOS_DE_COPIA) }).parse(request.params);
    const csv = await gerarCopia(request.user!.tenantId, tipo);
    await logAuditEvent({
      ...autor(request),
      action: "EXPORT_DATA",
      entityType: "TENANT_CONFIG",
      metadata: { tipo },
    });
    return reply.type("text/csv; charset=utf-8").send(csv);
  });
}
