import { FastifyInstance } from "fastify";
import { clientesController } from "./clientes.controller.js";
import { requireAuth } from "../../shared/security/require-auth.js";
import { requireRole } from "../../shared/security/require-role.js";
import { requireSubscription } from "../../shared/security/require-subscription.js";

export async function clientesRoutes(app: FastifyInstance) {
  // Todas as rotas de clientes requerem autenticação
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requireSubscription);
  app.addHook("preHandler", requireRole(["admin", "operador"]));

  app.get("/", clientesController.listar);
  app.post("/", clientesController.cadastrar);
  app.post(
    "/confirmar-acesso",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    clientesController.confirmarAcesso
  );
  app.get("/:document/saldo", clientesController.saldo);
  app.put("/:id/whatsapp", clientesController.autorizarWhatsapp);
  app.delete("/:id/whatsapp", clientesController.removerWhatsapp);
  app.get("/documento/:document", clientesController.buscarPorCpf);
}

/**
 * Exclusão de dados (LGPD). Fica fora do bloqueio de assinatura: uma loja com pagamento pendente
 * continua obrigada a atender o pedido do cliente.
 */
export async function clientesExclusaoRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requireRole(["admin"]));

  app.post(
    "/:id/excluir",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    clientesController.excluir
  );
}
