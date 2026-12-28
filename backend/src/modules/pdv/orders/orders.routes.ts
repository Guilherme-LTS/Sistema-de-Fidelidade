import { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "../../../shared/errors/app-error.js";
import { successResponse } from "../../../shared/http/response.js";
import { requireAuth } from "../../../shared/security/require-auth.js";
import { requireRole } from "../../../shared/security/require-role.js";
import { requirePdvEnabled } from "../../../shared/security/require-entitlement.js";
import {
  requireSubscription,
  requireSubscriptionOrClosingOnly,
} from "../../../shared/security/require-subscription.js";
import { pdvOrdersService } from "./orders.service.js";

const uuidParamSchema = z.object({
  id: z.string().uuid(),
});

const itemParamSchema = z.object({
  id: z.string().uuid(),
  itemId: z.string().uuid(),
});

const listOrdersQuerySchema = z.object({
  status: z.string().optional(),
  channel: z.enum(["counter", "table", "comanda", "takeout", "delivery"]).optional(),
  cashShiftId: z.string().uuid().optional(),
  q: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const createOrderBodySchema = z.object({
  channel: z.enum(["counter", "table", "comanda", "takeout", "delivery"]),
  tableId: z.string().uuid().nullable().optional(),
  comandaCode: z.string().max(30).nullable().optional(),
  guestCount: z.number().int().min(1).max(99).optional(),
  customerLabel: z.string().max(80).nullable().optional(),
  deliveryFeeCents: z.number().int().min(0).max(2_147_483_647).optional(),
  deliveryInfo: z.record(z.unknown()).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  terminalId: z.string().uuid().nullable().optional(),
  cashShiftId: z.string().uuid().nullable().optional(),
  serviceFeeBps: z.number().int().min(0).max(3000).optional(),
});

const addItemBodySchema = z.object({
  productId: z.string().uuid(),
  quantityMillis: z.number().int().positive().max(10_000_000).optional(),
  modifiers: z
    .array(
      z.object({
        modifierOptionId: z.string().uuid(),
        quantity: z.number().int().min(1).max(50).optional(),
      })
    )
    .optional(),
  notes: z.string().max(300).nullable().optional(),
  seatLabel: z.string().max(20).nullable().optional(),
});

const updateItemBodySchema = z.object({
  quantityMillis: z.number().int().positive().max(10_000_000).optional(),
  notes: z.string().max(300).nullable().optional(),
  seatLabel: z.string().max(20).nullable().optional(),
});

const removeItemSchema = z.object({
  reason: z.string().max(300).optional(),
  wasProduced: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => (typeof v === "boolean" ? v : v === "true"))
    .optional(),
  supervisorPin: z.string().min(4).max(6).optional(),
});

const discountBodySchema = z.object({
  discountCents: z.number().int().min(0).max(2_147_483_647),
  reason: z.string().max(300).optional(),
  supervisorPin: z.string().min(4).max(6).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const serviceFeeBodySchema = z.object({
  enabled: z.boolean(),
  serviceFeeBps: z.number().int().min(0).max(3000).optional(),
});

const deliveryStatusBodySchema = z.object({
  deliveryStatus: z.enum(["preparing", "out_for_delivery", "delivered", "returned"]),
  driverName: z.string().max(80).optional(),
});

const checkoutBodySchema = z.object({
  cashShiftId: z.string().uuid(),
  customerDocument: z.string().max(18).nullable().optional(),
  customerName: z.string().max(120).nullable().optional(),
  lgpdConsent: z.boolean().optional(),
  cashbackRedeemCents: z.number().int().min(0).max(2_147_483_647).optional(),
  hybridEarnChoice: z.enum(["cashback", "points"]).optional(),
  customerPinCode: z.string().max(10).nullable().optional(),
  firePendingToKds: z.boolean().optional(),
  allowPartial: z.boolean().optional(),
  payments: z
    .array(
      z.object({
        method: z.enum([
          "cash",
          "pix_static",
          "pix_dynamic",
          "credit_card",
          "debit_card",
          "voucher_meal",
          "store_credit",
          "other",
        ]),
        amountCents: z.number().int().positive().max(2_147_483_647),
        tenderedCents: z.number().int().min(0).max(2_147_483_647).optional(),
        cardBrand: z.string().max(30).optional(),
        installments: z.number().int().min(1).max(24).optional(),
        nsu: z.string().max(60).optional(),
        authCode: z.string().max(60).optional(),
        acquirer: z.string().max(40).optional(),
        providerRef: z.string().max(120).optional(),
      })
    )
    .default([]),
});

const cancelOrderBodySchema = z.object({
  reason: z.string().min(5, "Motivo obrigatório (mínimo 5 caracteres).").max(400),
  supervisorPin: z.string().regex(/^\d{4,6}$/, "PIN de supervisor inválido."),
  refundCashShiftId: z.string().uuid().nullable().optional(),
});

const syncDeltaQuerySchema = z.object({
  since: z.string().optional(),
});

function getIdempotencyKeyHeader(headers: Record<string, unknown>): string | null {
  const val = headers["idempotency-key"];
  if (typeof val === "string" && val.trim().length > 0) {
    return val.trim().slice(0, 120);
  }
  return null;
}

export async function ordersRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requirePdvEnabled);

  const canReadOrders = requireRole(["admin", "gerente", "operador", "garcom", "cozinha"]);
  const canOperateOrders = requireRole(["admin", "gerente", "operador", "garcom"]);
  const canCloseOrders = requireRole(["admin", "gerente", "operador"]);

  app.get(
    "/orders",
    { preHandler: [canReadOrders] },
    async (request, reply) => {
      const query = listOrdersQuerySchema.parse(request.query);
      const data = await pdvOrdersService.listOrders(request.user!.tenantId, query);
      return reply.send(successResponse(data));
    }
  );

  app.get(
    "/orders/:id",
    { preHandler: [canReadOrders] },
    async (request, reply) => {
      const { id } = uuidParamSchema.parse(request.params);
      const data = await pdvOrdersService.getOrderById(request.user!.tenantId, id);
      return reply.send(successResponse(data));
    }
  );

  app.post(
    "/orders",
    { preHandler: [canOperateOrders, requireSubscription] },
    async (request, reply) => {
      const body = createOrderBodySchema.parse(request.body);
      const idempotencyKey = getIdempotencyKeyHeader(request.headers);
      const result = await pdvOrdersService.createOrder(request.user!, {
        ...body,
        idempotencyKey,
      });
      if (result.replayed) {
        reply.header("Idempotent-Replay", "true");
        return reply.status(200).send(successResponse(result.order));
      }
      return reply.status(201).send(successResponse(result.order));
    }
  );

  app.post(
    "/orders/:id/items",
    { preHandler: [canOperateOrders, requireSubscription] },
    async (request, reply) => {
      const { id } = uuidParamSchema.parse(request.params);
      const body = addItemBodySchema.parse(request.body);
      const idempotencyKey = getIdempotencyKeyHeader(request.headers);
      const result = await pdvOrdersService.addItem(request.user!, id, {
        ...body,
        idempotencyKey,
      });
      if (result.replayed) {
        reply.header("Idempotent-Replay", "true");
        return reply.status(200).send(successResponse(result.order));
      }
      return reply.status(201).send(successResponse(result.order));
    }
  );

  app.patch(
    "/orders/:id/items/:itemId",
    { preHandler: [canOperateOrders, requireSubscription] },
    async (request, reply) => {
      const { id, itemId } = itemParamSchema.parse(request.params);
      const body = updateItemBodySchema.parse(request.body);
      const data = await pdvOrdersService.updateItem(request.user!, id, itemId, body);
      return reply.send(successResponse(data));
    }
  );

  app.delete(
    "/orders/:id/items/:itemId",
    { preHandler: [canOperateOrders, requireSubscription] },
    async (request, reply) => {
      const { id, itemId } = itemParamSchema.parse(request.params);
      const rawBody =
        request.body && typeof request.body === "object"
          ? (request.body as Record<string, unknown>)
          : {};
      const rawQuery =
        request.query && typeof request.query === "object"
          ? (request.query as Record<string, unknown>)
          : {};

      if (
        rawQuery.supervisorPin !== undefined &&
        rawQuery.supervisorPin !== null &&
        String(rawQuery.supervisorPin).trim() !== ""
      ) {
        throw new AppError(
          "Envie o PIN de supervisor no cabeçalho X-Supervisor-Pin ou corpo JSON, nunca na URL.",
          400,
          "PIN_IN_QUERY_FORBIDDEN"
        );
      }

      const headerPinRaw = request.headers["x-supervisor-pin"];
      const headerPin =
        typeof headerPinRaw === "string" && headerPinRaw.trim().length > 0
          ? headerPinRaw.trim()
          : undefined;
      const safeQuery = { ...rawQuery };
      delete safeQuery.supervisorPin;
      const parsed = removeItemSchema.parse({
        ...safeQuery,
        ...rawBody,
        ...(headerPin !== undefined ? { supervisorPin: headerPin } : {}),
      });
      const data = await pdvOrdersService.removeItem(
        request.user!,
        id,
        itemId,
        parsed,
        request.ip
      );
      return reply.send(successResponse(data));
    }
  );

  app.post(
    "/orders/:id/fire",
    { preHandler: [canOperateOrders, requireSubscription] },
    async (request, reply) => {
      const { id } = uuidParamSchema.parse(request.params);
      const data = await pdvOrdersService.fireOrderToKds(request.user!, id);
      return reply.send(successResponse(data));
    }
  );

  app.patch(
    "/orders/:id/discount",
    { preHandler: [canCloseOrders, requireSubscription] },
    async (request, reply) => {
      const { id } = uuidParamSchema.parse(request.params);
      const body = discountBodySchema.parse(request.body);
      const data = await pdvOrdersService.updateDiscount(
        request.user!,
        id,
        body,
        request.ip
      );
      return reply.send(successResponse(data));
    }
  );

  app.patch(
    "/orders/:id/service-fee",
    { preHandler: [canOperateOrders, requireSubscription] },
    async (request, reply) => {
      const { id } = uuidParamSchema.parse(request.params);
      const body = serviceFeeBodySchema.parse(request.body);
      const data = await pdvOrdersService.updateServiceFee(request.user!, id, body);
      return reply.send(successResponse(data));
    }
  );

  app.patch(
    "/orders/:id/delivery-status",
    { preHandler: [canOperateOrders, requireSubscription] },
    async (request, reply) => {
      const { id } = uuidParamSchema.parse(request.params);
      const body = deliveryStatusBodySchema.parse(request.body);
      const data = await pdvOrdersService.updateDeliveryStatus(
        request.user!,
        id,
        body
      );
      return reply.send(successResponse(data));
    }
  );

  app.post(
    "/orders/:id/checkout",
    { preHandler: [canCloseOrders, requireSubscriptionOrClosingOnly] },
    async (request, reply) => {
      const { id } = uuidParamSchema.parse(request.params);
      const body = checkoutBodySchema.parse(request.body);
      const idempotencyKey = getIdempotencyKeyHeader(request.headers);
      const result = await pdvOrdersService.checkout(
        request.user!,
        id,
        body,
        idempotencyKey,
        request.ip
      );
      if (result.replayed) {
        reply.header("Idempotent-Replay", "true");
      }
      return reply.status(result.statusCode).send(successResponse(result.body));
    }
  );

  app.post(
    "/orders/:id/cancel",
    { preHandler: [canCloseOrders] },
    async (request, reply) => {
      const { id } = uuidParamSchema.parse(request.params);
      const body = cancelOrderBodySchema.parse(request.body);
      const data = await pdvOrdersService.cancelOrder(
        request.user!,
        id,
        body,
        request.ip
      );
      return reply.send(successResponse(data));
    }
  );

  app.get(
    "/sync/delta",
    { preHandler: [canReadOrders] },
    async (request, reply) => {
      const query = syncDeltaQuerySchema.parse(request.query);
      const data = await pdvOrdersService.getSyncDelta(
        request.user!.tenantId,
        query.since
      );
      return reply.send(successResponse(data));
    }
  );
}
