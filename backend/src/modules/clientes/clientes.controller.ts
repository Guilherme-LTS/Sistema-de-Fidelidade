import { FastifyRequest, FastifyReply } from "fastify";
import { z } from "zod";
import { clientesService } from "./clientes.service.js";
import { exclusaoDadosService } from "./exclusao-dados.service.js";
import { whatsappClienteService } from "./whatsapp-cliente.service.js";
import { consumerSignupService } from "../public/consumer-signup.service.js";
import { successResponse } from "../../shared/http/response.js";

const listarQuerySchema = z.object({
  busca: z.string().optional(),
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(15),
});

const cadastrarBodySchema = z.object({
  nome: z.string().optional(),
  document: z.string().min(11), // CPF
  lgpdConsentimento: z.boolean().refine(val => val === true, {
    message: "É necessário aceitar os termos de LGPD.",
  }),
});

const confirmarAcessoBodySchema = z.object({
  document: z.string().min(11),
  code: z.string().trim().regex(/^\d{6}$/, "O código deve ter 6 dígitos."),
  identidadeConferida: z.literal(true, {
    errorMap: () => ({ message: "Confira um documento com foto do cliente antes de confirmar." }),
  }),
});

const clienteParamsSchema = z.object({ id: z.coerce.number().int().positive() });

const excluirBodySchema = z.object({
  document: z.string().min(11, "Digite o CPF do cliente para confirmar."),
  pedidoConfirmado: z.literal(true, {
    errorMap: () => ({ message: "Confirme que o pedido veio do próprio cliente ou do responsável por ele." }),
  }),
});

const whatsappBodySchema = z.object({
  telefone: z.string().min(10, "Informe o celular com DDD.").max(20),
  autorizado: z.literal(true, {
    errorMap: () => ({ message: "Pergunte ao cliente e marque a autorização para continuar." }),
  }),
});

export class ClientesController {
  async autorizarWhatsapp(request: FastifyRequest, _reply: FastifyReply) {
    const { id } = clienteParamsSchema.parse(request.params);
    const { telefone } = whatsappBodySchema.parse(request.body);
    const { tenantId, authUserId } = request.user!;
    return successResponse(
      await whatsappClienteService.autorizar({ tenantId, customerId: id, operatorId: authUserId, telefone, ipAddress: request.ip }),
      "WhatsApp salvo."
    );
  }

  async removerWhatsapp(request: FastifyRequest, _reply: FastifyReply) {
    const { id } = clienteParamsSchema.parse(request.params);
    const { tenantId, authUserId } = request.user!;
    return successResponse(
      await whatsappClienteService.remover({ tenantId, customerId: id, operatorId: authUserId, ipAddress: request.ip }),
      "WhatsApp removido."
    );
  }

  async excluir(request: FastifyRequest, _reply: FastifyReply) {
    const { id } = clienteParamsSchema.parse(request.params);
    const body = excluirBodySchema.parse(request.body);
    await exclusaoDadosService.excluirDaLoja({
      tenantId: request.user!.tenantId,
      customerId: id,
      document: body.document,
      operatorId: request.user!.authUserId,
      ipAddress: request.ip,
    });
    return successResponse(null, "Dados do cliente excluídos.");
  }

  async confirmarAcesso(request: FastifyRequest, _reply: FastifyReply) {
    const body = confirmarAcessoBodySchema.parse(request.body);
    const result = await consumerSignupService.confirmAtCounter({
      tenantId: request.user!.tenantId,
      operatorId: request.user!.authUserId,
      document: body.document,
      code: body.code,
      ipAddress: request.ip,
    });
    return successResponse(result, "Acesso do cliente confirmado.");
  }

  async listar(request: FastifyRequest, reply: FastifyReply) {
    const query = listarQuerySchema.parse(request.query);
    const tenantId = request.user!.tenantId;

    const resultado = await clientesService.listarClientes(tenantId, query);

    return successResponse(resultado);
  }

  async cadastrar(request: FastifyRequest, reply: FastifyReply) {
    const body = cadastrarBodySchema.parse(request.body);
    const tenantId = request.user!.tenantId;
    const operatorId = request.user!.tenantUserId;

    const cliente = await clientesService.cadastrarCliente(tenantId, operatorId, body);

    return reply.status(201).send(successResponse(cliente, "Cliente cadastrado com sucesso."));
  }

  async saldo(request: FastifyRequest<{ Params: { document: string } }>, reply: FastifyReply) {
    const tenantId = request.user!.tenantId;
    const document = request.params.document;

    const saldo = await clientesService.consultarSaldo(tenantId, document);

    return successResponse(saldo);
  }

  async buscarPorCpf(request: FastifyRequest<{ Params: { document: string } }>, reply: FastifyReply) {
    const tenantId = request.user!.tenantId;
    const document = request.params.document;

    const cliente = await clientesService.obterStatusClientePorCpf(tenantId, document);
    
    // Return null data if not found instead of 404, easier for the form logic
    return successResponse(cliente);
  }
}

export const clientesController = new ClientesController();
