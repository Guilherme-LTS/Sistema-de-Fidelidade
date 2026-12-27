import { FastifyInstance } from "fastify";
import { z } from "zod";
import { successResponse } from "../../../shared/http/response.js";
import { requireAuth } from "../../../shared/security/require-auth.js";
import { requirePdvEnabled } from "../../../shared/security/require-entitlement.js";
import { requireRole } from "../../../shared/security/require-role.js";
import { requireSubscription } from "../../../shared/security/require-subscription.js";
import { catalogService } from "./catalog.service.js";

const idParamSchema = z.object({
  id: z.string().uuid(),
});

const lookupQuerySchema = z.object({
  code: z.string().min(1).max(60),
  pluLength: z.enum(["4", "5"]).optional(),
  mode: z.enum(["weight", "price"]).optional(),
});

const MAX_PG_INT = 2_147_483_647;

const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: z.string().trim().max(20).nullable().optional(),
  kdsStationId: z.string().uuid().nullable().optional(),
  sortOrder: z.number().int().min(0).max(MAX_PG_INT).optional(),
  isActive: z.boolean().optional(),
});

const updateCategorySchema = createCategorySchema.partial();

const createProductSchema = z.object({
  categoryId: z.string().uuid().nullable().optional(),
  sku: z.string().trim().max(60).nullable().optional(),
  barcode: z.string().trim().max(60).nullable().optional(),
  name: z.string().trim().min(1).max(120),
  shortName: z.string().trim().max(40).nullable().optional(),
  description: z.string().max(1000).nullable().optional(),
  imageUrl: z.string().url().max(2000).nullable().optional(),
  unit: z.enum(["UN", "KG", "G", "L", "ML"]).optional(),
  priceCents: z.number().int().min(0).max(MAX_PG_INT),
  costCents: z.number().int().min(0).max(MAX_PG_INT).nullable().optional(),
  ncm: z.string().trim().max(10).nullable().optional(),
  cest: z.string().trim().max(10).nullable().optional(),
  cfopDefault: z.string().trim().max(6).optional(),
  csosnCst: z.string().trim().max(6).optional(),
  originCode: z.number().int().min(0).max(8).optional(),
  taxRules: z.record(z.unknown()).nullable().optional(),
  trackInventory: z.boolean().optional(),
  stockQuantityMillis: z.number().int().min(0).max(MAX_PG_INT).optional(),
  minStockMillis: z.number().int().min(0).max(MAX_PG_INT).optional(),
  loyaltyEligible: z.boolean().optional(),
  isAlcoholic: z.boolean().optional(),
  isActive: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(MAX_PG_INT).optional(),
  modifierGroupIds: z.array(z.string().uuid()).optional(),
});

const updateProductSchema = createProductSchema.omit({ stockQuantityMillis: true }).partial();

const availabilitySchema = z.object({
  isAvailable: z.boolean(),
});

const stockAdjustSchema = z.object({
  deltaMillis: z
    .number()
    .int()
    .min(-MAX_PG_INT)
    .max(MAX_PG_INT)
    .refine((v) => v !== 0, "deltaMillis não pode ser zero."),
  reason: z.enum(["restock", "waste", "audit_adjust"]),
  notes: z.string().max(500).nullable().optional(),
});

const modifierOptionSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(80),
  priceDeltaCents: z.number().int().min(0).max(MAX_PG_INT),
  linkedProductId: z.string().uuid().nullable().optional(),
  isAvailable: z.boolean().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(MAX_PG_INT).optional(),
});

const createModifierGroupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  minSelect: z.number().int().min(0).max(MAX_PG_INT).optional(),
  maxSelect: z.number().int().min(1).max(MAX_PG_INT).optional(),
  allowRepeat: z.boolean().optional(),
  isActive: z.boolean().optional(),
  options: z.array(modifierOptionSchema).optional(),
});

const updateModifierGroupSchema = createModifierGroupSchema.partial();

export async function catalogRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requirePdvEnabled);

  const managerWriteGuard = [requireSubscription, requireRole(["admin", "gerente"])];

  // Snapshot completo do catálogo para o PDV
  app.get("/catalog", async (request) => {
    const data = await catalogService.getCatalogSnapshot(request.user!.tenantId);
    return successResponse(data);
  });

  // Lookup por código de barras / SKU / EAN-13 de balança
  app.get("/catalog/lookup", async (request) => {
    const query = lookupQuerySchema.parse(request.query);
    const data = await catalogService.lookupByCode(request.user!.tenantId, query.code, {
      pluLength: query.pluLength ? (Number(query.pluLength) as 4 | 5) : undefined,
      mode: query.mode,
    });
    return successResponse(data);
  });

  // Categorias
  app.post("/catalog/categories", { preHandler: managerWriteGuard }, async (request, reply) => {
    const body = createCategorySchema.parse(request.body);
    const data = await catalogService.createCategory(
      request.user!.tenantId,
      request.user!.tenantUserId,
      body
    );
    return reply.status(201).send(successResponse(data, "Categoria criada com sucesso."));
  });

  app.patch(
    "/catalog/categories/:id",
    { preHandler: managerWriteGuard },
    async (request) => {
      const { id } = idParamSchema.parse(request.params);
      const body = updateCategorySchema.parse(request.body);
      const data = await catalogService.updateCategory(
        request.user!.tenantId,
        request.user!.tenantUserId,
        id,
        body
      );
      return successResponse(data, "Categoria atualizada com sucesso.");
    }
  );

  app.delete(
    "/catalog/categories/:id",
    { preHandler: managerWriteGuard },
    async (request) => {
      const { id } = idParamSchema.parse(request.params);
      const data = await catalogService.deleteCategory(
        request.user!.tenantId,
        request.user!.tenantUserId,
        id
      );
      return successResponse(data, "Categoria removida com sucesso.");
    }
  );

  // Produtos
  app.post("/catalog/products", { preHandler: managerWriteGuard }, async (request, reply) => {
    const body = createProductSchema.parse(request.body);
    const data = await catalogService.createProduct(
      request.user!.tenantId,
      request.user!.tenantUserId,
      body
    );
    return reply.status(201).send(successResponse(data, "Produto criado com sucesso."));
  });

  app.patch(
    "/catalog/products/:id",
    { preHandler: managerWriteGuard },
    async (request) => {
      const { id } = idParamSchema.parse(request.params);
      const body = updateProductSchema.parse(request.body);
      const data = await catalogService.updateProduct(
        request.user!.tenantId,
        request.user!.tenantUserId,
        id,
        body
      );
      return successResponse(data, "Produto atualizado com sucesso.");
    }
  );

  app.delete(
    "/catalog/products/:id",
    { preHandler: managerWriteGuard },
    async (request) => {
      const { id } = idParamSchema.parse(request.params);
      const data = await catalogService.deleteProduct(
        request.user!.tenantId,
        request.user!.tenantUserId,
        id
      );
      return successResponse(data, "Produto removido com sucesso.");
    }
  );

  // Modo 86 (disponibilidade rápida — permite admin, gerente e cozinha)
  app.patch(
    "/catalog/products/:id/availability",
    { preHandler: [requireSubscription, requireRole(["admin", "gerente", "cozinha"])] },
    async (request) => {
      const { id } = idParamSchema.parse(request.params);
      const body = availabilitySchema.parse(request.body);
      const data = await catalogService.toggleAvailability(
        request.user!.tenantId,
        request.user!.tenantUserId,
        id,
        body.isAvailable
      );
      return successResponse(
        data,
        body.isAvailable ? "Produto marcado como disponível." : "Produto pausado (Modo 86)."
      );
    }
  );

  // Ajuste de estoque
  app.post(
    "/catalog/products/:id/stock-adjust",
    { preHandler: managerWriteGuard },
    async (request) => {
      const { id } = idParamSchema.parse(request.params);
      const body = stockAdjustSchema.parse(request.body);
      const data = await catalogService.adjustStock(
        request.user!.tenantId,
        request.user!.tenantUserId,
        id,
        body
      );
      return successResponse(data, "Estoque ajustado com sucesso.");
    }
  );

  // Grupos de adicionais / modificadores
  app.get("/catalog/modifier-groups", async (request) => {
    const data = await catalogService.listModifierGroups(request.user!.tenantId);
    return successResponse(data);
  });

  app.post(
    "/catalog/modifier-groups",
    { preHandler: managerWriteGuard },
    async (request, reply) => {
      const body = createModifierGroupSchema.parse(request.body);
      const data = await catalogService.createModifierGroup(
        request.user!.tenantId,
        request.user!.tenantUserId,
        body
      );
      return reply
        .status(201)
        .send(successResponse(data, "Grupo de adicionais criado com sucesso."));
    }
  );

  app.patch(
    "/catalog/modifier-groups/:id",
    { preHandler: managerWriteGuard },
    async (request) => {
      const { id } = idParamSchema.parse(request.params);
      const body = updateModifierGroupSchema.parse(request.body);
      const data = await catalogService.updateModifierGroup(
        request.user!.tenantId,
        request.user!.tenantUserId,
        id,
        body
      );
      return successResponse(data, "Grupo de adicionais atualizado com sucesso.");
    }
  );

  app.delete(
    "/catalog/modifier-groups/:id",
    { preHandler: managerWriteGuard },
    async (request) => {
      const { id } = idParamSchema.parse(request.params);
      const data = await catalogService.deleteModifierGroup(
        request.user!.tenantId,
        request.user!.tenantUserId,
        id
      );
      return successResponse(data, "Grupo de adicionais removido com sucesso.");
    }
  );

  // Seed rápido de demonstração para tenants vazios
  app.post(
    "/catalog/seed-demo",
    { preHandler: managerWriteGuard },
    async (request) => {
      const data = await catalogService.seedDemo(
        request.user!.tenantId,
        request.user!.tenantUserId
      );
      return successResponse(data, "Estrutura inicial criada com sucesso.");
    }
  );
}
