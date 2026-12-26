import { FastifyInstance } from "fastify";
import { z } from "zod";
import { successResponse } from "../../../shared/http/response.js";
import { requireAuth } from "../../../shared/security/require-auth.js";
import { requirePdvEnabled } from "../../../shared/security/require-entitlement.js";
import { requireRole } from "../../../shared/security/require-role.js";
import { parseReportDateRange, pdvReportsService } from "./reports.service.js";

const reportPeriodQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
});

export async function reportsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requirePdvEnabled);
  app.addHook("preHandler", requireRole(["admin", "gerente"]));

  app.get("/reports/summary", async (request, reply) => {
    const query = reportPeriodQuerySchema.parse(request.query);
    const range = parseReportDateRange(query.from, query.to);
    const data = await pdvReportsService.getSummary(request.user!.tenantId, range);
    return reply.send(successResponse(data));
  });

  app.get("/reports/sales-by-hour", async (request, reply) => {
    const query = reportPeriodQuerySchema.parse(request.query);
    const range = parseReportDateRange(query.from, query.to);
    const data = await pdvReportsService.getSalesByHour(request.user!.tenantId, range);
    return reply.send(successResponse(data));
  });

  app.get("/reports/loyalty-comparison", async (request, reply) => {
    const query = reportPeriodQuerySchema.parse(request.query);
    const range = parseReportDateRange(query.from, query.to);
    const data = await pdvReportsService.getLoyaltyComparison(request.user!.tenantId, range);
    return reply.send(successResponse(data));
  });

  app.get("/reports/abc-products", async (request, reply) => {
    const query = reportPeriodQuerySchema.parse(request.query);
    const range = parseReportDateRange(query.from, query.to);
    const data = await pdvReportsService.getAbcProducts(request.user!.tenantId, range);
    return reply.send(successResponse(data));
  });

  app.get("/reports/exceptions", async (request, reply) => {
    const query = reportPeriodQuerySchema.parse(request.query);
    const range = parseReportDateRange(query.from, query.to);
    const data = await pdvReportsService.getExceptions(request.user!.tenantId, range);
    return reply.send(successResponse(data));
  });
}
