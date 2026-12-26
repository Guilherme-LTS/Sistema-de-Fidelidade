import { FastifyInstance } from "fastify";
import { requireAuth } from "../../shared/security/require-auth.js";
import { requireRole } from "../../shared/security/require-role.js";
import { requireSubscription } from "../../shared/security/require-subscription.js";
import { usuariosController } from "./usuarios.controller.js";

export async function usuariosRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requireSubscription);

  const adminOnly = { preHandler: [requireRole(["admin"])] };
  const adminOrManager = { preHandler: [requireRole(["admin", "gerente"])] };

  app.get("/", adminOnly, (req, rep) => usuariosController.listar(req, rep));
  app.post("/", adminOnly, (req, rep) => usuariosController.criar(req, rep));
  app.put<{ Params: { id: string } }>("/:id", adminOnly, (req, rep) => usuariosController.atualizar(req, rep));
  app.patch<{ Params: { id: string } }>("/:id/status", adminOnly, (req, rep) => usuariosController.alterarStatus(req, rep));
  app.delete<{ Params: { id: string } }>("/:id", adminOnly, (req, rep) => usuariosController.excluir(req, rep));

  app.put<{ Params: { id: string } }>("/:id/pin", adminOrManager, (req, rep) =>
    usuariosController.definirPin(req, rep)
  );
  app.put<{ Params: { id: string } }>("/:id/permissions", adminOnly, (req, rep) =>
    usuariosController.atualizarPermissoes(req, rep)
  );
}
