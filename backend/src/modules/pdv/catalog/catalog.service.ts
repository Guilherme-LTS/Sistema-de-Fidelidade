import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "../../../infra/database/db.js";
import {
  catalogCategories,
  catalogModifierGroups,
  catalogModifierOptions,
  catalogProductModifierGroups,
  catalogProducts,
  inventoryMovements,
  kdsStations,
} from "../../../infra/database/schema.js";
import { logAuditEvent } from "../../../shared/audit.service.js";
import { AppError, ConflictError, NotFoundError } from "../../../shared/errors/app-error.js";
import { parseScaleEan13Barcode } from "../pdv.calculator.js";
import { pdvBroadcaster } from "../realtime.broadcaster.js";

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export interface StockReservationInput {
  tenantId: string;
  productId: string;
  quantityMillis: number;
  orderId?: string | null;
  operatorId?: string | null;
  idempotencyKey?: string | null;
  notes?: string | null;
}

export interface CategoryInput {
  name: string;
  color?: string | null;
  kdsStationId?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export interface ProductInput {
  categoryId?: string | null;
  sku?: string | null;
  barcode?: string | null;
  name: string;
  shortName?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  unit?: "UN" | "KG" | "G" | "L" | "ML";
  priceCents: number;
  costCents?: number | null;
  ncm?: string | null;
  cest?: string | null;
  cfopDefault?: string;
  csosnCst?: string;
  originCode?: number;
  taxRules?: Record<string, unknown> | null;
  trackInventory?: boolean;
  stockQuantityMillis?: number;
  minStockMillis?: number;
  loyaltyEligible?: boolean;
  isAlcoholic?: boolean;
  isActive?: boolean;
  isAvailable?: boolean;
  sortOrder?: number;
  modifierGroupIds?: string[];
}

export interface ModifierOptionInput {
  id?: string;
  name: string;
  priceDeltaCents: number;
  linkedProductId?: string | null;
  isActive?: boolean;
  isAvailable?: boolean;
  sortOrder?: number;
}

export interface ModifierGroupInput {
  name: string;
  minSelect?: number;
  maxSelect?: number;
  allowRepeat?: boolean;
  isActive?: boolean;
  options?: ModifierOptionInput[];
}

export interface StockAdjustInput {
  deltaMillis: number;
  reason: "restock" | "waste" | "audit_adjust";
  notes?: string | null;
}

export const catalogService = {
  async getCatalogSnapshot(tenantId: string) {
    const [categories, products, modifierGroups, modifierOptions, productLinks, stations] =
      await Promise.all([
        db
          .select()
          .from(catalogCategories)
          .where(and(eq(catalogCategories.tenantId, tenantId), isNull(catalogCategories.deletedAt)))
          .orderBy(asc(catalogCategories.sortOrder), asc(catalogCategories.name)),
        db
          .select()
          .from(catalogProducts)
          .where(and(eq(catalogProducts.tenantId, tenantId), isNull(catalogProducts.deletedAt)))
          .orderBy(asc(catalogProducts.sortOrder), asc(catalogProducts.name)),
        db
          .select()
          .from(catalogModifierGroups)
          .where(
            and(
              eq(catalogModifierGroups.tenantId, tenantId),
              isNull(catalogModifierGroups.deletedAt)
            )
          )
          .orderBy(asc(catalogModifierGroups.name)),
        db
          .select()
          .from(catalogModifierOptions)
          .where(
            and(
              eq(catalogModifierOptions.tenantId, tenantId),
              eq(catalogModifierOptions.isActive, true)
            )
          )
          .orderBy(asc(catalogModifierOptions.sortOrder), asc(catalogModifierOptions.name)),
        db
          .select()
          .from(catalogProductModifierGroups)
          .where(eq(catalogProductModifierGroups.tenantId, tenantId))
          .orderBy(asc(catalogProductModifierGroups.sortOrder)),
        db
          .select()
          .from(kdsStations)
          .where(and(eq(kdsStations.tenantId, tenantId), isNull(kdsStations.deletedAt)))
          .orderBy(asc(kdsStations.name)),
      ]);

    const optionsByGroup = new Map<string, typeof modifierOptions>();
    for (const opt of modifierOptions) {
      const list = optionsByGroup.get(opt.groupId) ?? [];
      list.push(opt);
      optionsByGroup.set(opt.groupId, list);
    }

    const activeGroupIds = new Set(modifierGroups.map((g) => g.id));
    const linksByProduct = new Map<string, string[]>();
    for (const link of productLinks) {
      if (!activeGroupIds.has(link.modifierGroupId)) continue;
      const list = linksByProduct.get(link.productId) ?? [];
      list.push(link.modifierGroupId);
      linksByProduct.set(link.productId, list);
    }

    const enrichedProducts = products.map((product) => ({
      ...product,
      modifierGroupIds: linksByProduct.get(product.id) ?? [],
    }));

    const enrichedGroups = modifierGroups.map((group) => ({
      ...group,
      options: optionsByGroup.get(group.id) ?? [],
    }));

    const catalogVersion =
      products.reduce((sum, p) => sum + p.version, 0) + products.length + categories.length;

    return {
      categories,
      products: enrichedProducts,
      modifierGroups: enrichedGroups,
      stations,
      catalogVersion,
    };
  },

  async lookupByCode(
    tenantId: string,
    code: string,
    options?: { pluLength?: 4 | 5; mode?: "weight" | "price" }
  ) {
    const cleaned = code.trim();
    if (!cleaned) {
      throw new AppError("Código de busca vazio.", 400, "EMPTY_LOOKUP_CODE");
    }

    const [directProduct] = await db
      .select()
      .from(catalogProducts)
      .where(
        and(
          eq(catalogProducts.tenantId, tenantId),
          eq(catalogProducts.isActive, true),
          isNull(catalogProducts.deletedAt),
          or(eq(catalogProducts.barcode, cleaned), eq(catalogProducts.sku, cleaned))
        )
      )
      .limit(1);

    if (directProduct) {
      const links = await db
        .select({ modifierGroupId: catalogProductModifierGroups.modifierGroupId })
        .from(catalogProductModifierGroups)
        .innerJoin(
          catalogModifierGroups,
          and(
            eq(catalogModifierGroups.id, catalogProductModifierGroups.modifierGroupId),
            eq(catalogModifierGroups.tenantId, tenantId),
            eq(catalogModifierGroups.isActive, true),
            isNull(catalogModifierGroups.deletedAt)
          )
        )
        .where(
          and(
            eq(catalogProductModifierGroups.tenantId, tenantId),
            eq(catalogProductModifierGroups.productId, directProduct.id)
          )
        )
        .orderBy(asc(catalogProductModifierGroups.sortOrder));

      return {
        matchedBy: directProduct.barcode === cleaned ? "barcode" : "sku",
        product: {
          ...directProduct,
          modifierGroupIds: links.map((l) => l.modifierGroupId),
        },
        scaleInfo: null,
      };
    }

    const scaleInfo = parseScaleEan13Barcode(cleaned, options);
    if (scaleInfo.isScaleBarcode && scaleInfo.plu) {
      const plu = scaleInfo.plu;
      const pluNoZeros = plu.replace(/^0+/, "") || "0";

      const [scaleProduct] = await db
        .select()
        .from(catalogProducts)
        .where(
          and(
            eq(catalogProducts.tenantId, tenantId),
            eq(catalogProducts.isActive, true),
            isNull(catalogProducts.deletedAt),
            or(
              eq(catalogProducts.barcode, plu),
              eq(catalogProducts.sku, plu),
              eq(catalogProducts.barcode, pluNoZeros),
              eq(catalogProducts.sku, pluNoZeros)
            )
          )
        )
        .limit(1);

      if (scaleProduct) {
        const links = await db
          .select({ modifierGroupId: catalogProductModifierGroups.modifierGroupId })
          .from(catalogProductModifierGroups)
          .innerJoin(
            catalogModifierGroups,
            and(
              eq(catalogModifierGroups.id, catalogProductModifierGroups.modifierGroupId),
              eq(catalogModifierGroups.tenantId, tenantId),
              eq(catalogModifierGroups.isActive, true),
              isNull(catalogModifierGroups.deletedAt)
            )
          )
          .where(
            and(
              eq(catalogProductModifierGroups.tenantId, tenantId),
              eq(catalogProductModifierGroups.productId, scaleProduct.id)
            )
          )
          .orderBy(asc(catalogProductModifierGroups.sortOrder));

        const resolvedScaleInfo = parseScaleEan13Barcode(cleaned, {
          ...options,
          productUnit: scaleProduct.unit,
        });

        return {
          matchedBy: "scale_barcode" as const,
          product: {
            ...scaleProduct,
            modifierGroupIds: links.map((l) => l.modifierGroupId),
          },
          scaleInfo: resolvedScaleInfo,
        };
      }
    }

    throw new NotFoundError("Produto não encontrado para o código informado.");
  },

  async createCategory(tenantId: string, operatorId: string, input: CategoryInput) {
    if (input.kdsStationId) {
      const [station] = await db
        .select({ id: kdsStations.id })
        .from(kdsStations)
        .where(
          and(
            eq(kdsStations.id, input.kdsStationId),
            eq(kdsStations.tenantId, tenantId),
            isNull(kdsStations.deletedAt)
          )
        )
        .limit(1);
      if (!station) {
        throw new NotFoundError("Estação KDS não encontrada.");
      }
    }

    const [created] = await db
      .insert(catalogCategories)
      .values({
        tenantId,
        name: input.name.trim(),
        color: input.color ?? null,
        kdsStationId: input.kdsStationId ?? null,
        sortOrder: input.sortOrder ?? 0,
        isActive: input.isActive ?? true,
      })
      .returning();

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "PDV_CATALOG_UPDATE",
      entityType: "catalog_category",
      entityId: created.id,
      metadata: { op: "create", name: created.name },
    });

    void pdvBroadcaster.notifyCatalog(tenantId, "category.created", {
      categoryId: created.id,
    });

    return created;
  },

  async updateCategory(
    tenantId: string,
    operatorId: string,
    categoryId: string,
    input: Partial<CategoryInput>
  ) {
    const [existing] = await db
      .select()
      .from(catalogCategories)
      .where(
        and(
          eq(catalogCategories.id, categoryId),
          eq(catalogCategories.tenantId, tenantId),
          isNull(catalogCategories.deletedAt)
        )
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Categoria não encontrada.");
    }

    if (input.kdsStationId) {
      const [station] = await db
        .select({ id: kdsStations.id })
        .from(kdsStations)
        .where(
          and(
            eq(kdsStations.id, input.kdsStationId),
            eq(kdsStations.tenantId, tenantId),
            isNull(kdsStations.deletedAt)
          )
        )
        .limit(1);
      if (!station) {
        throw new NotFoundError("Estação KDS não encontrada.");
      }
    }

    const [updated] = await db
      .update(catalogCategories)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
        ...(input.kdsStationId !== undefined ? { kdsStationId: input.kdsStationId } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(catalogCategories.id, categoryId), eq(catalogCategories.tenantId, tenantId)))
      .returning();

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "PDV_CATALOG_UPDATE",
      entityType: "catalog_category",
      entityId: updated.id,
      metadata: { op: "update", changes: input },
    });

    void pdvBroadcaster.notifyCatalog(tenantId, "category.updated", {
      categoryId: updated.id,
    });

    return updated;
  },

  async deleteCategory(tenantId: string, operatorId: string, categoryId: string) {
    const deleted = await db.transaction(async (tx) => {
      const nowIso = new Date().toISOString();
      const [removed] = await tx
        .update(catalogCategories)
        .set({
          isActive: false,
          deletedAt: nowIso,
          updatedAt: nowIso,
        })
        .where(
          and(
            eq(catalogCategories.id, categoryId),
            eq(catalogCategories.tenantId, tenantId),
            isNull(catalogCategories.deletedAt)
          )
        )
        .returning();

      if (!removed) {
        throw new NotFoundError("Categoria não encontrada.");
      }

      await tx
        .update(catalogProducts)
        .set({
          categoryId: null,
          version: sql`${catalogProducts.version} + 1`,
          updatedAt: nowIso,
        })
        .where(
          and(
            eq(catalogProducts.tenantId, tenantId),
            eq(catalogProducts.categoryId, categoryId),
            isNull(catalogProducts.deletedAt)
          )
        );

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "catalog_category",
        entityId: removed.id,
        metadata: { op: "delete", name: removed.name },
        tx,
      });

      return removed;
    });

    void pdvBroadcaster.notifyCatalog(tenantId, "category.deleted", {
      categoryId: deleted.id,
    });

    return { id: deleted.id };
  },

  async createProduct(tenantId: string, operatorId: string, input: ProductInput) {
    if (input.stockQuantityMillis !== undefined && input.stockQuantityMillis < 0) {
      throw new AppError(
        "A quantidade inicial de estoque não pode ser negativa.",
        400,
        "INVALID_STOCK_QUANTITY"
      );
    }

    try {
      const result = await db.transaction(async (tx) => {
        if (input.categoryId) {
          const [cat] = await tx
            .select({ id: catalogCategories.id })
            .from(catalogCategories)
            .where(
              and(
                eq(catalogCategories.id, input.categoryId),
                eq(catalogCategories.tenantId, tenantId),
                isNull(catalogCategories.deletedAt)
              )
            )
            .limit(1);
          if (!cat) {
            throw new NotFoundError("Categoria não encontrada.");
          }
        }

        const uniqueGroupIds = Array.from(new Set(input.modifierGroupIds ?? []));
        if (uniqueGroupIds.length > 0) {
          const validGroups = await tx
            .select({ id: catalogModifierGroups.id })
            .from(catalogModifierGroups)
            .where(
              and(
                eq(catalogModifierGroups.tenantId, tenantId),
                isNull(catalogModifierGroups.deletedAt),
                inArray(catalogModifierGroups.id, uniqueGroupIds)
              )
            );
          if (validGroups.length !== uniqueGroupIds.length) {
            throw new NotFoundError("Um ou mais grupos de adicionais não foram encontrados.");
          }
        }

        const [created] = await tx
          .insert(catalogProducts)
          .values({
            tenantId,
            categoryId: input.categoryId ?? null,
            sku: input.sku?.trim() || null,
            barcode: input.barcode?.trim() || null,
            name: input.name.trim(),
            shortName: input.shortName?.trim() || null,
            description: input.description ?? null,
            imageUrl: input.imageUrl ?? null,
            unit: input.unit ?? "UN",
            priceCents: input.priceCents,
            costCents: input.costCents ?? null,
            ncm: input.ncm ?? null,
            cest: input.cest ?? null,
            cfopDefault: input.cfopDefault ?? "5102",
            csosnCst: input.csosnCst ?? "102",
            originCode: input.originCode ?? 0,
            taxRules: input.taxRules ?? null,
            trackInventory: input.trackInventory ?? false,
            stockQuantityMillis: input.stockQuantityMillis ?? 0,
            minStockMillis: input.minStockMillis ?? 0,
            loyaltyEligible: input.loyaltyEligible ?? true,
            isAlcoholic: input.isAlcoholic ?? false,
            isActive: input.isActive ?? true,
            isAvailable: input.isAvailable ?? true,
            sortOrder: input.sortOrder ?? 0,
          })
          .returning();

        if (uniqueGroupIds.length > 0) {
          await tx.insert(catalogProductModifierGroups).values(
            uniqueGroupIds.map((modifierGroupId, index) => ({
              tenantId,
              productId: created.id,
              modifierGroupId,
              sortOrder: index,
            }))
          );
        }

        await logAuditEvent({
          tenantId,
          operatorId,
          action: "PDV_CATALOG_UPDATE",
          entityType: "catalog_product",
          entityId: created.id,
          metadata: { op: "create", name: created.name, priceCents: created.priceCents },
          tx,
        });

        return {
          ...created,
          modifierGroupIds: uniqueGroupIds,
        };
      });

      void pdvBroadcaster.notifyCatalog(tenantId, "product.created", {
        productId: result.id,
      });

      return result;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Já existe um produto ativo com este SKU ou código de barras.");
      }
      throw err;
    }
  },

  async updateProduct(
    tenantId: string,
    operatorId: string,
    productId: string,
    input: Partial<Omit<ProductInput, "stockQuantityMillis">>
  ) {
    try {
      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(catalogProducts)
          .where(
            and(
              eq(catalogProducts.id, productId),
              eq(catalogProducts.tenantId, tenantId),
              isNull(catalogProducts.deletedAt)
            )
          )
          .limit(1);

        if (!existing) {
          throw new NotFoundError("Produto não encontrado.");
        }

        if (input.categoryId) {
          const [cat] = await tx
            .select({ id: catalogCategories.id })
            .from(catalogCategories)
            .where(
              and(
                eq(catalogCategories.id, input.categoryId),
                eq(catalogCategories.tenantId, tenantId),
                isNull(catalogCategories.deletedAt)
              )
            )
            .limit(1);
          if (!cat) {
            throw new NotFoundError("Categoria não encontrada.");
          }
        }

        const [updated] = await tx
          .update(catalogProducts)
          .set({
            ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
            ...(input.sku !== undefined ? { sku: input.sku?.trim() || null } : {}),
            ...(input.barcode !== undefined ? { barcode: input.barcode?.trim() || null } : {}),
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(input.shortName !== undefined
              ? { shortName: input.shortName?.trim() || null }
              : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
            ...(input.unit !== undefined ? { unit: input.unit } : {}),
            ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
            ...(input.costCents !== undefined ? { costCents: input.costCents } : {}),
            ...(input.ncm !== undefined ? { ncm: input.ncm } : {}),
            ...(input.cest !== undefined ? { cest: input.cest } : {}),
            ...(input.cfopDefault !== undefined ? { cfopDefault: input.cfopDefault } : {}),
            ...(input.csosnCst !== undefined ? { csosnCst: input.csosnCst } : {}),
            ...(input.originCode !== undefined ? { originCode: input.originCode } : {}),
            ...(input.taxRules !== undefined ? { taxRules: input.taxRules } : {}),
            ...(input.trackInventory !== undefined ? { trackInventory: input.trackInventory } : {}),
            ...(input.minStockMillis !== undefined ? { minStockMillis: input.minStockMillis } : {}),
            ...(input.loyaltyEligible !== undefined
              ? { loyaltyEligible: input.loyaltyEligible }
              : {}),
            ...(input.isAlcoholic !== undefined ? { isAlcoholic: input.isAlcoholic } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.isAvailable !== undefined ? { isAvailable: input.isAvailable } : {}),
            ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
            version: sql`${catalogProducts.version} + 1`,
            updatedAt: new Date().toISOString(),
          })
          .where(and(eq(catalogProducts.id, productId), eq(catalogProducts.tenantId, tenantId)))
          .returning();

        let modifierGroupIds: string[];
        if (input.modifierGroupIds !== undefined) {
          const uniqueGroupIds = Array.from(new Set(input.modifierGroupIds));
          if (uniqueGroupIds.length > 0) {
            const validGroups = await tx
              .select({ id: catalogModifierGroups.id })
              .from(catalogModifierGroups)
              .where(
                and(
                  eq(catalogModifierGroups.tenantId, tenantId),
                  isNull(catalogModifierGroups.deletedAt),
                  inArray(catalogModifierGroups.id, uniqueGroupIds)
                )
              );
            if (validGroups.length !== uniqueGroupIds.length) {
              throw new NotFoundError("Um ou mais grupos de adicionais não foram encontrados.");
            }
          }

          await tx
            .delete(catalogProductModifierGroups)
            .where(
              and(
                eq(catalogProductModifierGroups.tenantId, tenantId),
                eq(catalogProductModifierGroups.productId, productId)
              )
            );

          if (uniqueGroupIds.length > 0) {
            await tx.insert(catalogProductModifierGroups).values(
              uniqueGroupIds.map((modifierGroupId, index) => ({
                tenantId,
                productId,
                modifierGroupId,
                sortOrder: index,
              }))
            );
          }

          modifierGroupIds = uniqueGroupIds;
        } else {
          const links = await tx
            .select({ modifierGroupId: catalogProductModifierGroups.modifierGroupId })
            .from(catalogProductModifierGroups)
            .where(
              and(
                eq(catalogProductModifierGroups.tenantId, tenantId),
                eq(catalogProductModifierGroups.productId, productId)
              )
            )
            .orderBy(asc(catalogProductModifierGroups.sortOrder));
          modifierGroupIds = links.map((l) => l.modifierGroupId);
        }

        await logAuditEvent({
          tenantId,
          operatorId,
          action: "PDV_CATALOG_UPDATE",
          entityType: "catalog_product",
          entityId: updated.id,
          metadata: { op: "update", changes: input },
          tx,
        });

        return {
          ...updated,
          modifierGroupIds,
        };
      });

      void pdvBroadcaster.notifyCatalog(tenantId, "product.updated", {
        productId: result.id,
      });

      return result;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Já existe um produto ativo com este SKU ou código de barras.");
      }
      throw err;
    }
  },

  async deleteProduct(tenantId: string, operatorId: string, productId: string) {
    const [deleted] = await db
      .update(catalogProducts)
      .set({
        isActive: false,
        isAvailable: false,
        deletedAt: new Date().toISOString(),
        version: sql`${catalogProducts.version} + 1`,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(catalogProducts.id, productId),
          eq(catalogProducts.tenantId, tenantId),
          isNull(catalogProducts.deletedAt)
        )
      )
      .returning();

    if (!deleted) {
      throw new NotFoundError("Produto não encontrado.");
    }

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "PDV_CATALOG_UPDATE",
      entityType: "catalog_product",
      entityId: deleted.id,
      metadata: { op: "delete", name: deleted.name },
    });

    void pdvBroadcaster.notifyCatalog(tenantId, "product.deleted", {
      productId: deleted.id,
    });

    return { id: deleted.id };
  },

  async toggleAvailability(
    tenantId: string,
    operatorId: string,
    productId: string,
    isAvailable: boolean
  ) {
    const [updated] = await db
      .update(catalogProducts)
      .set({
        isAvailable,
        version: sql`${catalogProducts.version} + 1`,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(catalogProducts.id, productId),
          eq(catalogProducts.tenantId, tenantId),
          isNull(catalogProducts.deletedAt)
        )
      )
      .returning();

    if (!updated) {
      throw new NotFoundError("Produto não encontrado.");
    }

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "PDV_TOGGLE_AVAILABILITY",
      entityType: "catalog_product",
      entityId: updated.id,
      metadata: { name: updated.name, isAvailable },
    });

    const eventPayload = {
      productId: updated.id,
      name: updated.name,
      isAvailable: updated.isAvailable,
      version: updated.version,
    };

    void pdvBroadcaster.notifyCatalog(tenantId, "product.availability_changed", eventPayload);
    void pdvBroadcaster.notifyKds(tenantId, "product.availability_changed", eventPayload);

    return updated;
  },

  async adjustStock(
    tenantId: string,
    operatorId: string,
    productId: string,
    input: StockAdjustInput
  ) {
    if (!Number.isInteger(input.deltaMillis) || input.deltaMillis === 0) {
      throw new AppError(
        "O ajuste de estoque (deltaMillis) deve ser um inteiro diferente de zero.",
        400,
        "INVALID_STOCK_DELTA"
      );
    }

    const result = await db.transaction(async (tx) => {
      const [product] = await tx
        .select()
        .from(catalogProducts)
        .where(
          and(
            eq(catalogProducts.id, productId),
            eq(catalogProducts.tenantId, tenantId),
            isNull(catalogProducts.deletedAt)
          )
        )
        .for("update");

      if (!product) {
        throw new NotFoundError("Produto não encontrado.");
      }

      const balanceAfterMillis = product.stockQuantityMillis + input.deltaMillis;

      const [updatedProduct] = await tx
        .update(catalogProducts)
        .set({
          stockQuantityMillis: balanceAfterMillis,
          version: sql`${catalogProducts.version} + 1`,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(catalogProducts.id, productId), eq(catalogProducts.tenantId, tenantId)))
        .returning();

      const [movement] = await tx
        .insert(inventoryMovements)
        .values({
          tenantId,
          productId,
          deltaMillis: input.deltaMillis,
          balanceAfterMillis,
          reason: input.reason,
          operatorId,
          notes: input.notes ?? null,
        })
        .returning();

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "catalog_product_stock",
        entityId: productId,
        metadata: {
          reason: input.reason,
          deltaMillis: input.deltaMillis,
          balanceAfterMillis,
          notes: input.notes ?? null,
        },
        tx,
      });

      return {
        product: updatedProduct,
        movement,
      };
    });

    void pdvBroadcaster.notifyCatalog(tenantId, "product.stock_adjusted", {
      productId: result.product.id,
      balanceAfterMillis: result.movement.balanceAfterMillis,
      version: result.product.version,
    });

    return result;
  },

  async listModifierGroups(tenantId: string) {
    const [groups, options] = await Promise.all([
      db
        .select()
        .from(catalogModifierGroups)
        .where(
          and(eq(catalogModifierGroups.tenantId, tenantId), isNull(catalogModifierGroups.deletedAt))
        )
        .orderBy(asc(catalogModifierGroups.name)),
      db
        .select()
        .from(catalogModifierOptions)
        .where(
          and(
            eq(catalogModifierOptions.tenantId, tenantId),
            eq(catalogModifierOptions.isActive, true)
          )
        )
        .orderBy(asc(catalogModifierOptions.sortOrder), asc(catalogModifierOptions.name)),
    ]);

    const optionsByGroup = new Map<string, typeof options>();
    for (const opt of options) {
      const list = optionsByGroup.get(opt.groupId) ?? [];
      list.push(opt);
      optionsByGroup.set(opt.groupId, list);
    }

    return groups.map((group) => ({
      ...group,
      options: optionsByGroup.get(group.id) ?? [],
    }));
  },

  async createModifierGroup(tenantId: string, operatorId: string, input: ModifierGroupInput) {
    const minSelect = input.minSelect ?? 0;
    const maxSelect = input.maxSelect ?? 1;
    const allowRepeat = input.allowRepeat ?? false;
    const activeOptionsCount = (input.options ?? []).filter((o) => o.isActive ?? true).length;

    if (maxSelect < minSelect) {
      throw new AppError(
        "A seleção máxima não pode ser menor que a seleção mínima.",
        400,
        "INVALID_MODIFIER_BOUNDS"
      );
    }
    if (!allowRepeat && minSelect > activeOptionsCount) {
      throw new AppError(
        "A seleção mínima não pode exceder a quantidade de opções ativas quando repetição não é permitida.",
        400,
        "INVALID_MODIFIER_BOUNDS"
      );
    }

    const result = await db.transaction(async (tx) => {
      const linkedProductIds = Array.from(
        new Set(
          (input.options ?? [])
            .map((o) => o.linkedProductId)
            .filter((id): id is string => Boolean(id))
        )
      );
      if (linkedProductIds.length > 0) {
        const validLinked = await tx
          .select({ id: catalogProducts.id })
          .from(catalogProducts)
          .where(
            and(
              eq(catalogProducts.tenantId, tenantId),
              isNull(catalogProducts.deletedAt),
              inArray(catalogProducts.id, linkedProductIds)
            )
          );
        if (validLinked.length !== linkedProductIds.length) {
          throw new NotFoundError(
            "Um ou mais produtos vinculados às opções de adicionais não foram encontrados."
          );
        }
      }

      const [group] = await tx
        .insert(catalogModifierGroups)
        .values({
          tenantId,
          name: input.name.trim(),
          minSelect,
          maxSelect,
          allowRepeat,
          isActive: input.isActive ?? true,
        })
        .returning();

      let options: (typeof catalogModifierOptions.$inferSelect)[] = [];
      if (input.options && input.options.length > 0) {
        options = await tx
          .insert(catalogModifierOptions)
          .values(
            input.options.map((opt, idx) => ({
              tenantId,
              groupId: group.id,
              name: opt.name.trim(),
              priceDeltaCents: opt.priceDeltaCents,
              linkedProductId: opt.linkedProductId ?? null,
              isAvailable: opt.isAvailable ?? true,
              isActive: opt.isActive ?? true,
              sortOrder: opt.sortOrder ?? idx,
            }))
          )
          .returning();
      }

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "catalog_modifier_group",
        entityId: group.id,
        metadata: { op: "create", name: group.name, optionsCount: options.length },
        tx,
      });

      return { ...group, options };
    });

    void pdvBroadcaster.notifyCatalog(tenantId, "modifier_group.created", {
      modifierGroupId: result.id,
    });

    return result;
  },

  async updateModifierGroup(
    tenantId: string,
    operatorId: string,
    groupId: string,
    input: Partial<ModifierGroupInput>
  ) {
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(catalogModifierGroups)
        .where(
          and(
            eq(catalogModifierGroups.id, groupId),
            eq(catalogModifierGroups.tenantId, tenantId),
            isNull(catalogModifierGroups.deletedAt)
          )
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Grupo de adicionais não encontrado.");
      }

      const nextMin = input.minSelect ?? existing.minSelect;
      const nextMax = input.maxSelect ?? existing.maxSelect;
      const nextAllowRepeat = input.allowRepeat ?? existing.allowRepeat;
      if (nextMax < nextMin) {
        throw new AppError(
          "A seleção máxima não pode ser menor que a seleção mínima.",
          400,
          "INVALID_MODIFIER_BOUNDS"
        );
      }

      const existingOptions = await tx
        .select()
        .from(catalogModifierOptions)
        .where(
          and(
            eq(catalogModifierOptions.tenantId, tenantId),
            eq(catalogModifierOptions.groupId, groupId)
          )
        );

      const activeOptionsCount =
        input.options !== undefined
          ? input.options.filter((o) => o.isActive ?? true).length
          : existingOptions.filter((o) => o.isActive).length;

      if (!nextAllowRepeat && nextMin > activeOptionsCount) {
        throw new AppError(
          "A seleção mínima não pode exceder a quantidade de opções ativas quando repetição não é permitida.",
          400,
          "INVALID_MODIFIER_BOUNDS"
        );
      }

      if (input.options !== undefined) {
        const linkedProductIds = Array.from(
          new Set(
            input.options
              .map((o) => o.linkedProductId)
              .filter((id): id is string => Boolean(id))
          )
        );
        if (linkedProductIds.length > 0) {
          const validLinked = await tx
            .select({ id: catalogProducts.id })
            .from(catalogProducts)
            .where(
              and(
                eq(catalogProducts.tenantId, tenantId),
                isNull(catalogProducts.deletedAt),
                inArray(catalogProducts.id, linkedProductIds)
              )
            );
          if (validLinked.length !== linkedProductIds.length) {
            throw new NotFoundError(
              "Um ou mais produtos vinculados às opções de adicionais não foram encontrados."
            );
          }
        }
      }

      const [updated] = await tx
        .update(catalogModifierGroups)
        .set({
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          minSelect: nextMin,
          maxSelect: nextMax,
          allowRepeat: nextAllowRepeat,
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedAt: new Date().toISOString(),
        })
        .where(
          and(eq(catalogModifierGroups.id, groupId), eq(catalogModifierGroups.tenantId, tenantId))
        )
        .returning();

      if (input.options !== undefined) {
        const existingMap = new Map(existingOptions.map((o) => [o.id, o]));
        const retainedIds = new Set<string>();

        for (let idx = 0; idx < input.options.length; idx++) {
          const opt = input.options[idx];
          if (opt.id && existingMap.has(opt.id)) {
            retainedIds.add(opt.id);
            await tx
              .update(catalogModifierOptions)
              .set({
                name: opt.name.trim(),
                priceDeltaCents: opt.priceDeltaCents,
                ...(opt.linkedProductId !== undefined
                  ? { linkedProductId: opt.linkedProductId }
                  : {}),
                isAvailable: opt.isAvailable ?? true,
                isActive: opt.isActive ?? true,
                sortOrder: opt.sortOrder ?? idx,
                updatedAt: new Date().toISOString(),
              })
              .where(
                and(
                  eq(catalogModifierOptions.id, opt.id),
                  eq(catalogModifierOptions.groupId, groupId),
                  eq(catalogModifierOptions.tenantId, tenantId)
                )
              );
          } else {
            await tx.insert(catalogModifierOptions).values({
              tenantId,
              groupId,
              name: opt.name.trim(),
              priceDeltaCents: opt.priceDeltaCents,
              linkedProductId: opt.linkedProductId ?? null,
              isAvailable: opt.isAvailable ?? true,
              isActive: opt.isActive ?? true,
              sortOrder: opt.sortOrder ?? idx,
            });
          }
        }

        const removedIds = existingOptions
          .filter((o) => o.isActive && !retainedIds.has(o.id))
          .map((o) => o.id);

        if (removedIds.length > 0) {
          await tx
            .update(catalogModifierOptions)
            .set({
              isActive: false,
              isAvailable: false,
              updatedAt: new Date().toISOString(),
            })
            .where(
              and(
                eq(catalogModifierOptions.tenantId, tenantId),
                eq(catalogModifierOptions.groupId, groupId),
                inArray(catalogModifierOptions.id, removedIds)
              )
            );
        }
      }

      const options = await tx
        .select()
        .from(catalogModifierOptions)
        .where(
          and(
            eq(catalogModifierOptions.tenantId, tenantId),
            eq(catalogModifierOptions.groupId, groupId),
            eq(catalogModifierOptions.isActive, true)
          )
        )
        .orderBy(asc(catalogModifierOptions.sortOrder), asc(catalogModifierOptions.name));

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "catalog_modifier_group",
        entityId: groupId,
        metadata: { op: "update", name: updated.name },
        tx,
      });

      return { ...updated, options };
    });

    void pdvBroadcaster.notifyCatalog(tenantId, "modifier_group.updated", {
      modifierGroupId: result.id,
    });

    return result;
  },

  async deleteModifierGroup(tenantId: string, operatorId: string, groupId: string) {
    const result = await db.transaction(async (tx) => {
      const nowIso = new Date().toISOString();
      const [deleted] = await tx
        .update(catalogModifierGroups)
        .set({
          isActive: false,
          deletedAt: nowIso,
          updatedAt: nowIso,
        })
        .where(
          and(
            eq(catalogModifierGroups.id, groupId),
            eq(catalogModifierGroups.tenantId, tenantId),
            isNull(catalogModifierGroups.deletedAt)
          )
        )
        .returning();

      if (!deleted) {
        throw new NotFoundError("Grupo de adicionais não encontrado.");
      }

      await tx
        .update(catalogModifierOptions)
        .set({
          isActive: false,
          isAvailable: false,
          updatedAt: nowIso,
        })
        .where(
          and(
            eq(catalogModifierOptions.tenantId, tenantId),
            eq(catalogModifierOptions.groupId, groupId)
          )
        );

      await tx
        .delete(catalogProductModifierGroups)
        .where(
          and(
            eq(catalogProductModifierGroups.tenantId, tenantId),
            eq(catalogProductModifierGroups.modifierGroupId, groupId)
          )
        );

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "catalog_modifier_group",
        entityId: groupId,
        metadata: { op: "delete", name: deleted.name },
        tx,
      });

      return { id: deleted.id };
    });

    void pdvBroadcaster.notifyCatalog(tenantId, "modifier_group.deleted", {
      modifierGroupId: result.id,
    });

    return result;
  },

  async seedDemo(tenantId: string, operatorId: string) {
    const result = await db.transaction(async (tx) => {
      // Lock no tenant para evitar corrida concorrente criando categorias/estações duplicadas
      await tx.execute(sql`SELECT id FROM tenants WHERE id = ${tenantId} FOR UPDATE`);

      const existingStations = await tx
        .select()
        .from(kdsStations)
        .where(and(eq(kdsStations.tenantId, tenantId), isNull(kdsStations.deletedAt)));

      let stations = existingStations;
      let stationsCreated = 0;

      if (existingStations.length === 0) {
        stations = await tx
          .insert(kdsStations)
          .values([
            {
              tenantId,
              name: "Cozinha",
              slug: "cozinha",
              targetPrepSeconds: 900,
              alertPrepSeconds: 1500,
              isActive: true,
            },
            {
              tenantId,
              name: "Bar",
              slug: "bar",
              targetPrepSeconds: 300,
              alertPrepSeconds: 600,
              isActive: true,
            },
          ])
          .returning();
        stationsCreated = stations.length;
      }

      const existingCategories = await tx
        .select()
        .from(catalogCategories)
        .where(and(eq(catalogCategories.tenantId, tenantId), isNull(catalogCategories.deletedAt)));

      let categories = existingCategories;
      let categoriesCreated = 0;

      if (existingCategories.length === 0) {
        const cozinha = stations.find((s) => s.slug === "cozinha") ?? stations[0];
        const bar = stations.find((s) => s.slug === "bar") ?? stations[0];

        categories = await tx
          .insert(catalogCategories)
          .values([
            {
              tenantId,
              name: "Pratos & Lanches",
              color: "#006323",
              kdsStationId: cozinha?.id ?? null,
              sortOrder: 0,
              isActive: true,
            },
            {
              tenantId,
              name: "Bebidas",
              color: "#2E9B4F",
              kdsStationId: bar?.id ?? null,
              sortOrder: 1,
              isActive: true,
            },
            {
              tenantId,
              name: "Sobremesas",
              color: "#E8762C",
              kdsStationId: cozinha?.id ?? null,
              sortOrder: 2,
              isActive: true,
            },
          ])
          .returning();
        categoriesCreated = categories.length;
      }

      const existingProducts = await tx
        .select()
        .from(catalogProducts)
        .where(
          and(
            eq(catalogProducts.tenantId, tenantId),
            eq(catalogProducts.isActive, true),
            isNull(catalogProducts.deletedAt)
          )
        );

      let products = existingProducts;
      let productsCreated = 0;

      if (existingProducts.length === 0) {
        const lanchesCat =
          categories.find((c) => c.name === "Pratos & Lanches") ?? categories[0];
        const bebidasCat = categories.find((c) => c.name === "Bebidas") ?? categories[0];
        const sobremesasCat = categories.find((c) => c.name === "Sobremesas") ?? categories[0];

        products = await tx
          .insert(catalogProducts)
          .values([
            {
              tenantId,
              categoryId: lanchesCat?.id ?? null,
              name: "Hambúrguer Artesanal",
              shortName: "Burger",
              description: "Pão brioche, blend 160g, queijo cheddar e maionese da casa.",
              unit: "UN",
              priceCents: 3290,
              loyaltyEligible: true,
              isActive: true,
              isAvailable: true,
              sortOrder: 0,
            },
            {
              tenantId,
              categoryId: bebidasCat?.id ?? null,
              name: "Refrigerante Lata 350ml",
              shortName: "Refri Lata",
              description: "Bebida gelada em lata 350ml.",
              unit: "UN",
              priceCents: 750,
              loyaltyEligible: true,
              isActive: true,
              isAvailable: true,
              sortOrder: 0,
            },
            {
              tenantId,
              categoryId: sobremesasCat?.id ?? null,
              name: "Brownie com Sorvete",
              shortName: "Brownie",
              description: "Brownie de chocolate servido com bola de sorvete de creme.",
              unit: "UN",
              priceCents: 1890,
              loyaltyEligible: true,
              isActive: true,
              isAvailable: true,
              sortOrder: 0,
            },
          ])
          .returning();
        productsCreated = products.length;
      }

      if (stationsCreated > 0 || categoriesCreated > 0 || productsCreated > 0) {
        await logAuditEvent({
          tenantId,
          operatorId,
          action: "PDV_CATALOG_UPDATE",
          entityType: "catalog_seed_demo",
          metadata: { stationsCreated, categoriesCreated, productsCreated },
          tx,
        });
      }

      return {
        stationsCreated,
        categoriesCreated,
        productsCreated,
        stations,
        categories,
        products,
      };
    });

    if (
      result.stationsCreated > 0 ||
      result.categoriesCreated > 0 ||
      result.productsCreated > 0
    ) {
      void pdvBroadcaster.notifyCatalog(tenantId, "catalog.seeded", {
        stationsCreated: result.stationsCreated,
        categoriesCreated: result.categoriesCreated,
        productsCreated: result.productsCreated,
      });
    }

    return result;
  },

  /**
   * Reserva/baixa estoque dentro de uma transação existente com lock FOR UPDATE.
   * Ignora silenciosamente se o produto não controlar estoque (trackInventory = false).
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async reserveStockInTx(tx: any, input: StockReservationInput) {
    if (input.quantityMillis <= 0) {
      throw new AppError(
        "A quantidade para baixa de estoque deve ser positiva.",
        400,
        "INVALID_STOCK_QUANTITY"
      );
    }

    if (input.idempotencyKey) {
      const [existing] = await tx
        .select()
        .from(inventoryMovements)
        .where(
          and(
            eq(inventoryMovements.tenantId, input.tenantId),
            eq(inventoryMovements.idempotencyKey, input.idempotencyKey)
          )
        )
        .limit(1);
      if (existing) {
        return existing;
      }
    }

    const [product] = await tx
      .select()
      .from(catalogProducts)
      .where(
        and(
          eq(catalogProducts.id, input.productId),
          eq(catalogProducts.tenantId, input.tenantId)
        )
      )
      .for("update");

    if (!product) {
      throw new NotFoundError("Produto não encontrado para reserva de estoque.");
    }

    if (!product.trackInventory) {
      return null;
    }

    const deltaMillis = -Math.round(input.quantityMillis);
    const balanceAfterMillis = product.stockQuantityMillis + deltaMillis;

    await tx
      .update(catalogProducts)
      .set({
        stockQuantityMillis: balanceAfterMillis,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(catalogProducts.id, input.productId),
          eq(catalogProducts.tenantId, input.tenantId)
        )
      );

    const [movement] = await tx
      .insert(inventoryMovements)
      .values({
        tenantId: input.tenantId,
        productId: input.productId,
        orderId: input.orderId ?? null,
        deltaMillis,
        balanceAfterMillis,
        reason: "sale",
        operatorId: input.operatorId ?? null,
        notes: input.notes ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
      })
      .returning();

    return movement;
  },

  /**
   * Restaura estoque em caso de cancelamento ou estorno dentro de uma transação existente.
   * Ignora silenciosamente se o produto não existir ou não controlar estoque.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async restoreStockInTx(tx: any, input: StockReservationInput) {
    if (input.quantityMillis <= 0) {
      throw new AppError(
        "A quantidade para estorno de estoque deve ser positiva.",
        400,
        "INVALID_STOCK_QUANTITY"
      );
    }

    if (input.idempotencyKey) {
      const [existing] = await tx
        .select()
        .from(inventoryMovements)
        .where(
          and(
            eq(inventoryMovements.tenantId, input.tenantId),
            eq(inventoryMovements.idempotencyKey, input.idempotencyKey)
          )
        )
        .limit(1);
      if (existing) {
        return existing;
      }
    }

    const [product] = await tx
      .select()
      .from(catalogProducts)
      .where(
        and(
          eq(catalogProducts.id, input.productId),
          eq(catalogProducts.tenantId, input.tenantId)
        )
      )
      .for("update");

    if (!product || !product.trackInventory) {
      return null;
    }

    const deltaMillis = Math.round(input.quantityMillis);
    const balanceAfterMillis = product.stockQuantityMillis + deltaMillis;

    await tx
      .update(catalogProducts)
      .set({
        stockQuantityMillis: balanceAfterMillis,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(catalogProducts.id, input.productId),
          eq(catalogProducts.tenantId, input.tenantId)
        )
      );

    const [movement] = await tx
      .insert(inventoryMovements)
      .values({
        tenantId: input.tenantId,
        productId: input.productId,
        orderId: input.orderId ?? null,
        deltaMillis,
        balanceAfterMillis,
        reason: "sale_reversal",
        operatorId: input.operatorId ?? null,
        notes: input.notes ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
      })
      .returning();

    return movement;
  },
};
