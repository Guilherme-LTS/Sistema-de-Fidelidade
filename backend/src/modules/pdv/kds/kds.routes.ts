import { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "../../../shared/errors/app-error.js";
import { successResponse } from "../../../shared/http/response.js";
import { requireAuth } from "../../../shared/security/require-auth.js";
import { requirePdvEnabled } from "../../../shared/security/require-entitlement.js";
import { requireRole } from "../../../shared/security/require-role.js";
import { requireSubscription } from "../../../shared/security/require-subscription.js";
import { kdsService } from "./kds.service.js";

const idParamSchema = z.object({
  id: z.string().uuid(),
});

const createStationSchema = z.object({
  name: z.string().trim().min(1).max(80),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9-]+$/i, "O slug deve conter apenas letras, números e hífens."),
  targetPrepSeconds: z.number().int().min(30).max(14400).optional(),
  alertPrepSeconds: z.number().int().min(30).max(14400).optional(),
  printerConfig: z.record(z.unknown()).nullable().optional(),
  isActive: z.boolean().optional(),
});

const updateStationSchema = createStationSchema.partial();

const validTicketStatuses = ["queued", "in_progress", "ready", "bumped", "canceled"] as const;
const listTicketsQuerySchema = z.object({
  stationId: z.string().uuid().optional(),
  status: z.string().optional(),
});

const updateTicketStatusSchema = z.object({
  status: z.enum(["in_progress", "ready", "bumped"]),
});

const recallTicketSchema = z.object({
  stationId: z.string().uuid().optional(),
});

export async function kdsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requirePdvEnabled);

  const managerWriteGuard = [requireSubscription, requireRole(["admin", "gerente"])];
  const kitchenWriteGuard = [
    requireSubscription,
    requireRole(["admin", "gerente", "cozinha", "operador"]),
  ];

  // Estações KDS
  app.get("/kds/stations", async (request) => {
    const data = await kdsService.listStations(request.user!.tenantId);
    return successResponse(data);
  });

  app.post("/kds/stations", { preHandler: managerWriteGuard }, async (request, reply) => {
    const body = createStationSchema.parse(request.body);
    const data = await kdsService.createStation(
      request.user!.tenantId,
      request.user!.tenantUserId,
      body
    );
    return reply.status(201).send(successResponse(data, "Estação KDS criada com sucesso."));
  });

  app.patch("/kds/stations/:id", { preHandler: managerWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const body = updateStationSchema.parse(request.body);
    const data = await kdsService.updateStation(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id,
      body
    );
    return successResponse(data, "Estação KDS atualizada com sucesso.");
  });

  app.delete("/kds/stations/:id", { preHandler: managerWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const data = await kdsService.deleteStation(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id
    );
    return successResponse(data, "Estação KDS removida com sucesso.");
  });

  // Tickets KDS
  app.get("/kds/tickets", async (request) => {
    const query = listTicketsQuerySchema.parse(request.query);
    let statuses: (typeof validTicketStatuses)[number][] | undefined;
    if (query.status !== undefined) {
      const rawStatuses = query.status
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      const invalidStatuses = rawStatuses.filter(
        (s) => !(validTicketStatuses as readonly string[]).includes(s)
      );
      if (invalidStatuses.length > 0) {
        throw new AppError(
          `Status de ticket KDS inválido: ${invalidStatuses.join(", ")}. Valores permitidos: ${validTicketStatuses.join(", ")}.`,
          400,
          "INVALID_KDS_STATUS"
        );
      }
      statuses =
        rawStatuses.length > 0
          ? (rawStatuses as (typeof validTicketStatuses)[number][])
          : undefined;
    }

    const data = await kdsService.listTickets(request.user!.tenantId, {
      stationId: query.stationId,
      statuses,
    });
    return successResponse(data);
  });

  app.patch("/kds/tickets/:id/status", { preHandler: kitchenWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const body = updateTicketStatusSchema.parse(request.body);
    const data = await kdsService.updateTicketStatus(request.user!.tenantId, id, body.status);
    return successResponse(data, "Status do ticket atualizado com sucesso.");
  });

  app.post("/kds/tickets/recall", { preHandler: kitchenWriteGuard }, async (request) => {
    const body = recallTicketSchema.parse(request.body ?? {});
    const data = await kdsService.recallLastBumpedTicket(request.user!.tenantId, body.stationId);
    return successResponse(data, "Último ticket finalizado reaberto com sucesso.");
  });
}
