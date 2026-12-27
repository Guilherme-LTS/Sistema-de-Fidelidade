import { FastifyRequest, FastifyReply } from "fastify";
import { z } from "zod";
import { usuariosService } from "./usuarios.service.js";
import { successResponse } from "../../shared/http/response.js";

const teamRoleEnum = z.enum(["admin", "gerente", "operador", "garcom", "cozinha"]);

const criarUsuarioSchema = z.object({
  name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres").optional(),
  email: z.string().email("E-mail inválido"),
  password: z.string().min(6, "Senha deve ter pelo menos 6 caracteres").optional().or(z.literal("")),
  role: teamRoleEnum,
});

const atualizarUsuarioSchema = z.object({
  name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres").optional(),
  role: teamRoleEnum.optional(),
});

const definirPinSchema = z.object({
  pin: z.string().regex(/^\d{4,6}$/, "O PIN deve conter entre 4 e 6 dígitos numéricos."),
});

const atualizarPermissoesSchema = z.object({
  maxDiscountBps: z.number().int().min(0).max(10000).optional(),
  role: teamRoleEnum.optional(),
  permissions: z.record(z.string(), z.boolean()).nullable().optional(),
});

const alterarStatusSchema = z.object({
  isActive: z.boolean(),
});

const uuidParamSchema = z.object({
  id: z.string().uuid("ID de usuário inválido."),
});

export class UsuariosController {
  async listar(request: FastifyRequest, reply: FastifyReply) {
    const { tenantId } = request.user!;
    const usuarios = await usuariosService.listar(tenantId);
    return reply.send(successResponse(usuarios));
  }

  async criar(request: FastifyRequest, reply: FastifyReply) {
    const { tenantId, tenantUserId } = request.user!;
    const data = criarUsuarioSchema.parse(request.body);
    const novoUsuario = await usuariosService.criar(tenantId, tenantUserId, data);
    return reply.status(201).send(successResponse(novoUsuario));
  }

  async atualizar(request: FastifyRequest, reply: FastifyReply) {
    const { tenantId, tenantUserId } = request.user!;
    const { id } = uuidParamSchema.parse(request.params);
    const data = atualizarUsuarioSchema.parse(request.body);
    const usuarioAtualizado = await usuariosService.atualizar(tenantId, tenantUserId, id, data);
    return reply.send(successResponse(usuarioAtualizado));
  }

  async alterarStatus(request: FastifyRequest, reply: FastifyReply) {
    const { tenantId, tenantUserId } = request.user!;
    const { id } = uuidParamSchema.parse(request.params);
    const { isActive } = alterarStatusSchema.parse(request.body);
    const usuarioAtualizado = await usuariosService.alterarStatus(tenantId, tenantUserId, id, isActive);
    return reply.send(successResponse(usuarioAtualizado));
  }

  async excluir(request: FastifyRequest, reply: FastifyReply) {
    const { tenantId, tenantUserId } = request.user!;
    const { id } = uuidParamSchema.parse(request.params);
    await usuariosService.excluir(tenantId, tenantUserId, id);
    return reply.status(204).send();
  }

  async definirPin(request: FastifyRequest, reply: FastifyReply) {
    const { tenantId, tenantUserId, role } = request.user!;
    const { id } = uuidParamSchema.parse(request.params);
    const { pin } = definirPinSchema.parse(request.body);
    const result = await usuariosService.definirPin(tenantId, tenantUserId, role, id, pin);
    return reply.send(successResponse(result));
  }

  async atualizarPermissoes(request: FastifyRequest, reply: FastifyReply) {
    const { tenantId, tenantUserId } = request.user!;
    const { id } = uuidParamSchema.parse(request.params);
    const data = atualizarPermissoesSchema.parse(request.body);
    const result = await usuariosService.atualizarPermissoes(tenantId, tenantUserId, id, data);
    return reply.send(successResponse(result));
  }
}

export const usuariosController = new UsuariosController();
