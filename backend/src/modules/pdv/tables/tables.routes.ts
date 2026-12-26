import { FastifyInstance } from "fastify";
import { z } from "zod";
import { successResponse } from "../../../shared/http/response.js";
import { requireAuth } from "../../../shared/security/require-auth.js";
import { requirePdvEnabled } from "../../../shared/security/require-entitlement.js";
import { requireRole } from "../../../shared/security/require-role.js";
import { requireSubscription } from "../../../shared/security/require-subscription.js";
import { tablesService } from "./tables.service.js";

const idParamSchema = z.object({
  id: z.string().uuid(),
});

const createAreaSchema = z.object({
  name: z.string().trim().min(1).max(80),
  sortOrder: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

const updateAreaSchema = createAreaSchema.partial();

const createTableSchema = z.object({
  areaId: z.string().uuid().nullable().optional(),
  code: z.string().trim().min(1).max(20),
  label: z.string().trim().max(60).nullable().optional(),
  capacity: z.number().int().min(1).max(100).optional(),
  status: z.enum(["free", "reserved", "blocked"]).optional(),
  posX: z.number().int().optional(),
  posY: z.number().int().optional(),
});

const updateTableSchema = createTableSchema.partial();

const openTableSchema = z.object({
  guestCount: z.number().int().min(1).max(100).optional(),
  customerLabel: z.string().trim().max(80).nullable().optional(),
  terminalId: z.string().uuid().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

const transferTableSchema = z.object({
  targetTableId: z.string().uuid(),
});

const mergeTableSchema = z.object({
  sourceTableId: z.string().uuid(),
});

export async function tablesRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requirePdvEnabled);

  const managerWriteGuard = [requireSubscription, requireRole(["admin", "gerente"])];
  const floorWriteGuard = [
    requireSubscription,
    requireRole(["admin", "gerente", "operador", "garcom"]),
  ];

  // Áreas / Ambientes
  app.get("/tables/areas", async (request) => {
    const data = await tablesService.listAreas(request.user!.tenantId);
    return successResponse(data);
  });

  app.post("/tables/areas", { preHandler: managerWriteGuard }, async (request, reply) => {
    const body = createAreaSchema.parse(request.body);
    const data = await tablesService.createArea(
      request.user!.tenantId,
      request.user!.tenantUserId,
      body
    );
    return reply.status(201).send(successResponse(data, "Área criada com sucesso."));
  });

  app.patch("/tables/areas/:id", { preHandler: managerWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const body = updateAreaSchema.parse(request.body);
    const data = await tablesService.updateArea(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id,
      body
    );
    return successResponse(data, "Área atualizada com sucesso.");
  });

  app.delete("/tables/areas/:id", { preHandler: managerWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const data = await tablesService.deleteArea(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id
    );
    return successResponse(data, "Área removida com sucesso.");
  });

  // Mapa completo de mesas com resumo em tempo real
  app.get("/tables", async (request) => {
    const data = await tablesService.listTables(request.user!.tenantId);
    return successResponse(data);
  });

  app.post("/tables", { preHandler: managerWriteGuard }, async (request, reply) => {
    const body = createTableSchema.parse(request.body);
    const data = await tablesService.createTable(
      request.user!.tenantId,
      request.user!.tenantUserId,
      body
    );
    return reply.status(201).send(successResponse(data, "Mesa criada com sucesso."));
  });

  app.patch("/tables/:id", { preHandler: managerWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const body = updateTableSchema.parse(request.body);
    const data = await tablesService.updateTable(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id,
      body
    );
    return successResponse(data, "Mesa atualizada com sucesso.");
  });

  app.delete("/tables/:id", { preHandler: managerWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const data = await tablesService.deleteTable(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id
    );
    return successResponse(data, "Mesa removida com sucesso.");
  });

  // Operações de salão
  app.post("/tables/:id/open", { preHandler: floorWriteGuard }, async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const body = openTableSchema.parse(request.body ?? {});
    const data = await tablesService.openTable(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id,
      body
    );
    return reply.status(201).send(successResponse(data, "Mesa aberta com sucesso."));
  });

  app.post("/tables/:id/pre-bill", { preHandler: floorWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const data = await tablesService.requestPreBill(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id
    );
    return successResponse(data, "Pré-conta gerada com sucesso.");
  });

  app.post("/tables/:id/transfer", { preHandler: floorWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const body = transferTableSchema.parse(request.body);
    const data = await tablesService.transferTable(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id,
      body.targetTableId
    );
    return successResponse(data, "Mesa transferida com sucesso.");
  });

  app.post("/tables/:id/merge", { preHandler: floorWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const body = mergeTableSchema.parse(request.body);
    const data = await tablesService.mergeTables(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id,
      body.sourceTableId
    );
    return successResponse(data, "Mesas mescladas com sucesso.");
  });
}
