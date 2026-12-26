import { FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "../errors/app-error.js";

/**
 * Middleware para proteger rotas do módulo PDV.
 * Bloqueia com HTTP 403 e código PDV_MODULE_DISABLED quando o tenant não tem pdv_enabled = true.
 */
export async function requirePdvEnabled(request: FastifyRequest, _reply: FastifyReply) {
  if (!request.user?.pdvEnabled) {
    throw new AppError(
      "O módulo PDV não está ativado neste estabelecimento.",
      403,
      "PDV_MODULE_DISABLED"
    );
  }
}
