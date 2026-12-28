"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import {
  Barcode,
  Edit3,
  Grid2x2,
  Image as ImageIcon,
  Loader2,
  Minus,
  Percent,
  Plus,
  Search,
  Send,
  ShoppingCart,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { formatCPF, isValidCPF } from "@/lib/masks"
import {
  getCashbackWallet,
  type CashbackWallet,
} from "@/features/cashback/cashback.api"
import { pdvApi, formatCentsBRL, parseReaisToCents } from "../pdv.api"
import type { PdvOrder, PdvOrderChannel, PdvProduct } from "../pdv.types"
import {
  parseScaleEan13Barcode,
  playScannerBeep,
  useBarcodeScanner,
} from "../lib/barcode-scanner"
import { usePdv } from "./pdv-context"
import { CashClosedGate } from "./cash-register-modal"
import {
  CustomizationModal,
  isFractionalUnit,
  type CustomizedCartSelection,
  type SelectedModifierEntry,
} from "./customization-modal"
import {
  CheckoutModal,
  type LocalCartItemForCheckout,
} from "./checkout-modal"
import {
  CHANNEL_LABEL,
  formatQty,
  getCategoryAccentColor,
  removeOrderItemExact,
  safeUuid,
  verifySupervisorPinOnly,
} from "./pdv-order-actions"

const KDS_ITEM_STATUS_LABEL: Record<string, string> = {
  pending: "Pendente",
  sent: "Enviado",
  in_progress: "Preparando",
  preparing: "Preparando",
  ready: "Pronto",
  served: "Entregue",
  canceled: "Cancelado",
}

export function CounterPosView() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const searchParams = useSearchParams()
  const orderIdParam = searchParams.get("orderId")
  const autoCheckoutParam = searchParams.get("checkout") === "1"

  const {
    activeShift,
    activeOperator,
    isShiftLoading,
    catalog,
    isCatalogLoading,
    refreshCatalog,
    isOnline,
    soundMuted,
    cashModalOpen,
    pinModalOpen,
    setActiveOrderId,
    setCartHasItems,
  } = usePdv()

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const cpfQuickInputRef = useRef<HTMLInputElement | null>(null)
  const autoCheckoutFiredRef = useRef<string | null>(null)

  const [search, setSearch] = useState("")
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all")
  const [showPhotos, setShowPhotos] = useState(true)
  const [channel, setChannel] = useState<PdvOrderChannel>("counter")

  // Local optimistic cart (Balcão rápido / offline)
  const [localCart, setLocalCart] = useState<LocalCartItemForCheckout[]>([])
  const [selectedCartIdx, setSelectedCartIdx] = useState<number>(-1)
  const [discountCents, setDiscountCents] = useState(0)
  const [discountMeta, setDiscountMeta] = useState<{
    reason: string | null
    supervisorPin: string | null
  }>({ reason: null, supervisorPin: null })

  // Active backend order (when ?orderId=... from Mesas/Comandas)
  const [activeOrder, setActiveOrder] = useState<PdvOrder | null>(null)
  const [loadingOrder, setLoadingOrder] = useState(false)
  const [sendingToKds, setSendingToKds] = useState(false)

  // Quick CPF strip state
  const [cpfOpen, setCpfOpen] = useState(false)
  const [cpfInput, setCpfInput] = useState("")
  const [wallet, setWallet] = useState<CashbackWallet | null>(null)
  const [loadingWallet, setLoadingWallet] = useState(false)

  // Modals
  const [customizingProduct, setCustomizingProduct] = useState<PdvProduct | null>(null)
  const [editingCartItemId, setEditingCartItemId] = useState<string | null>(null)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [discountModalOpen, setDiscountModalOpen] = useState(false)
  const [discountInput, setDiscountInput] = useState("")
  const [discountReasonInput, setDiscountReasonInput] = useState("")
  const [discountPinInput, setDiscountPinInput] = useState("")
  const [discountError, setDiscountError] = useState<string | null>(null)
  const [verifyingDiscountPin, setVerifyingDiscountPin] = useState(false)

  // Cancel sent kitchen item mini-modal (P1-22-FE)
  const [cancelItemTarget, setCancelItemTarget] = useState<{
    itemId: string
    productName: string
  } | null>(null)
  const [cancelItemReason, setCancelItemReason] = useState("")
  const [cancelItemProduced, setCancelItemProduced] = useState(false)
  const [cancelItemPin, setCancelItemPin] = useState("")
  const [cancelingItem, setCancelingItem] = useState(false)

  // Visual flash on barcode scan
  const [scanFlash, setScanFlash] = useState<"ok" | "error" | null>(null)

  const loadOrder = useCallback(async (id: string) => {
    setLoadingOrder(true)
    try {
      const ord = await pdvApi.getOrder(id, { skipAuthRedirect: true })
      setActiveOrder(ord)
      setChannel(ord.channel)
      setActiveOrderId(ord.id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao carregar pedido.")
      setActiveOrder(null)
    } finally {
      setLoadingOrder(false)
    }
  }, [setActiveOrderId])

  useEffect(() => {
    if (orderIdParam) {
      void loadOrder(orderIdParam)
    } else {
      setActiveOrder(null)
      setActiveOrderId(null)
      autoCheckoutFiredRef.current = null
    }
  }, [orderIdParam, loadOrder, setActiveOrderId])

  useEffect(() => {
    if (
      autoCheckoutParam &&
      activeOrder &&
      autoCheckoutFiredRef.current !== activeOrder.id
    ) {
      autoCheckoutFiredRef.current = activeOrder.id
      setCheckoutOpen(true)
    }
  }, [autoCheckoutParam, activeOrder])

  // Sync cartHasItems to PdvContext for navigation warning
  const activeCartCount = activeOrder
    ? (activeOrder.items ?? []).filter((i) => !i.canceledAt).length
    : localCart.length

  useEffect(() => {
    setCartHasItems(localCart.length > 0)
  }, [localCart.length, setCartHasItems])

  useEffect(() => () => setCartHasItems(false), [setCartHasItems])

  // Warn beforeunload when local cart has items
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (localCart.length > 0) {
        e.preventDefault()
      }
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [localCart.length])

  const categories = useMemo(
    () =>
      (catalog.categories ?? [])
        .filter((c) => c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [catalog.categories]
  )

  const categoryMap = useMemo(() => {
    const map = new Map<string, { name: string; color: string | null; idx: number }>()
    categories.forEach((c, idx) => map.set(c.id, { name: c.name, color: c.color, idx }))
    return map
  }, [categories])

  const products = useMemo(
    () =>
      (catalog.products ?? [])
        .filter((p) => p.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [catalog.products]
  )

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return products.filter((p) => {
      if (selectedCategoryId !== "all" && p.categoryId !== selectedCategoryId) {
        return false
      }
      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        (p.shortName && p.shortName.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      )
    })
  }, [products, selectedCategoryId, search])

  const productHasModifiers = useCallback(
    (product: PdvProduct) => {
      if (product.modifierGroups && product.modifierGroups.some((g) => g.isActive)) {
        return true
      }
      return Boolean(product.modifierGroupIds && product.modifierGroupIds.length > 0)
    },
    []
  )

  const getAvailableStockMillis = useCallback(
    (product: PdvProduct, excludeLocalId?: string | null): number | null => {
      if (!product.trackInventory) return null
      const usedLocal = localCart
        .filter((it) => it.productId === product.id && it.localId !== excludeLocalId)
        .reduce((sum, it) => sum + it.quantityMillis, 0)
      return Math.max(0, (product.stockQuantityMillis ?? 0) - usedLocal)
    },
    [localCart]
  )

  const formatStockLabel = useCallback((millis: number, unit: string) => {
    const val = millis / 1000
    const text =
      isFractionalUnit(unit) && !Number.isInteger(val)
        ? val.toFixed(3).replace(".", ",")
        : String(Math.round(val))
    return `${text} ${unit}`
  }, [])

  const pushSelectionToCart = useCallback(
    async (
      product: PdvProduct,
      quantityMillis: number,
      modifiers: SelectedModifierEntry[],
      notes: string,
      replaceLocalId?: string | null
    ) => {
      if (!product.isAvailable) {
        toast.error(`${product.name} está ESGOTADO (Modo 86).`)
        return
      }

      if (product.trackInventory && !activeOrder) {
        const availableMillis = getAvailableStockMillis(product, replaceLocalId)
        if (availableMillis !== null && quantityMillis > availableMillis) {
          toast.error(
            availableMillis <= 0
              ? `Estoque esgotado para ${product.name}.`
              : `Estoque insuficiente para ${product.name}. Disponível: ${formatStockLabel(availableMillis, product.unit)}.`
          )
          return
        }
      }

      if (activeOrder) {
        try {
          const updated = await pdvApi.addOrderItem(
            activeOrder.id,
            {
              productId: product.id,
              quantityMillis,
              notes: notes || null,
              modifiers: modifiers.map((m) => ({
                modifierOptionId: m.modifierOptionId,
                quantity: m.quantity,
              })),
            },
            { skipAuthRedirect: true }
          )
          setActiveOrder(updated)
          void queryClient.invalidateQueries({ queryKey: ["pdv", "tables"] })
          toast.success(`${product.name} adicionado ao pedido #${updated.orderNumber}`)
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Erro ao lançar item.")
        }
        return
      }

      setLocalCart((prev) => {
        if (replaceLocalId) {
          return prev.map((it) =>
            it.localId === replaceLocalId
              ? { ...it, quantityMillis, modifiers, notes }
              : it
          )
        }
        // Merge identical items without modifiers/notes
        if (modifiers.length === 0 && !notes && quantityMillis % 1000 === 0) {
          const existingIdx = prev.findIndex(
            (it) =>
              it.productId === product.id &&
              it.modifiers.length === 0 &&
              !it.notes
          )
          if (existingIdx >= 0) {
            return prev.map((it, idx) =>
              idx === existingIdx
                ? { ...it, quantityMillis: it.quantityMillis + quantityMillis }
                : it
            )
          }
        }
        const next: LocalCartItemForCheckout = {
          localId: safeUuid(),
          productId: product.id,
          productName: product.name,
          unitPriceCents: product.priceCents,
          quantityMillis,
          loyaltyEligible: product.loyaltyEligible,
          notes,
          modifiers,
        }
        setSelectedCartIdx(prev.length)
        return [...prev, next]
      })
    },
    [activeOrder, getAvailableStockMillis, formatStockLabel, queryClient]
  )

  const handleProductTap = useCallback(
    (product: PdvProduct) => {
      if (!product.isAvailable) {
        toast.warning(`${product.name} está pausado (Modo 86).`)
        playScannerBeep("error", soundMuted)
        return
      }
      if (product.trackInventory && !activeOrder) {
        const availableMillis = getAvailableStockMillis(product)
        if (availableMillis !== null && availableMillis <= 0) {
          toast.error(`Estoque esgotado para ${product.name}.`)
          playScannerBeep("error", soundMuted)
          return
        }
      }
      if (productHasModifiers(product) || isFractionalUnit(product.unit)) {
        setEditingCartItemId(null)
        setCustomizingProduct(product)
        return
      }
      void pushSelectionToCart(product, 1000, [], "")
    },
    [productHasModifiers, pushSelectionToCart, soundMuted, activeOrder, getAvailableStockMillis]
  )

  const handleCustomizationConfirm = useCallback(
    (selection: CustomizedCartSelection) => {
      void pushSelectionToCart(
        selection.product,
        Math.round(selection.quantity * 1000),
        selection.modifiers,
        selection.notes,
        editingCartItemId
      )
      setEditingCartItemId(null)
    },
    [pushSelectionToCart, editingCartItemId]
  )

  // Barcode scanner handler (USB HID + EAN-13 scale labels prefix 2)
  const triggerScanFlash = (kind: "ok" | "error") => {
    setScanFlash(kind)
    window.setTimeout(() => setScanFlash(null), 160)
  }

  const handleBarcodeScan = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim()
      if (!code) return

      // 1. Direct barcode/SKU match
      let product = products.find(
        (p) => p.barcode === code || (p.sku && p.sku.toLowerCase() === code.toLowerCase())
      )
      let quantityMillis = 1000

      // 2. Scale EAN-13 prefix 2 parser
      if (!product) {
        const probe = parseScaleEan13Barcode(code, { mode: "price" })
        if (probe) {
          const pluNoZero = probe.plu.replace(/^0+/, "")
          product = products.find((p) => {
            const skuNorm = p.sku?.replace(/^0+/, "")
            const barcodeNorm = p.barcode?.replace(/^0+/, "")
            return (
              p.sku === probe.plu ||
              (pluNoZero.length > 0 && skuNorm === pluNoZero) ||
              p.barcode === probe.plu ||
              (pluNoZero.length > 0 && barcodeNorm === pluNoZero) ||
              p.barcode?.startsWith(`2${probe.plu}`)
            )
          })
          const isWeightUnit =
            product?.unit === "KG" || product?.unit === "G"
          const parsed = parseScaleEan13Barcode(code, {
            mode: isWeightUnit ? "weight" : "price",
          })
          if (product && parsed) {
            if (parsed.mode === "weight" && parsed.quantityMillis) {
              quantityMillis =
                product.unit === "G"
                  ? parsed.quantityMillis * 1000
                  : parsed.quantityMillis
            } else if (parsed.totalCents && product.priceCents > 0) {
              quantityMillis = Math.max(
                1,
                Math.round((parsed.totalCents / product.priceCents) * 1000)
              )
            }
          }
        }
      }

      if (!product) {
        playScannerBeep("error", soundMuted)
        triggerScanFlash("error")
        toast.error(`Código não encontrado: ${code}`)
        return
      }

      if (!product.isAvailable) {
        playScannerBeep("error", soundMuted)
        triggerScanFlash("error")
        toast.error(`Produto ESGOTADO (Modo 86): ${product.name}`)
        return
      }

      playScannerBeep("ok", soundMuted)
      triggerScanFlash("ok")
      if (productHasModifiers(product)) {
        setEditingCartItemId(null)
        setCustomizingProduct(product)
      } else {
        void pushSelectionToCart(product, quantityMillis, [], "")
      }
      setSearch("")
    },
    [products, soundMuted, productHasModifiers, pushSelectionToCart]
  )

  const modalOpen =
    Boolean(customizingProduct) ||
    checkoutOpen ||
    discountModalOpen ||
    Boolean(cancelItemTarget) ||
    cashModalOpen ||
    pinModalOpen

  useBarcodeScanner(
    handleBarcodeScan,
    (Boolean(activeShift) || Boolean(orderIdParam)) && !modalOpen
  )

  // Cart item quantity & removal
  const handleAdjustLocalQty = useCallback(
    (localId: string, deltaUnits: number) => {
      if (deltaUnits > 0) {
        const current = localCart.find((it) => it.localId === localId)
        const catalogProduct = current
          ? products.find((p) => p.id === current.productId)
          : undefined
        if (catalogProduct && !catalogProduct.isAvailable) {
          toast.error(`${catalogProduct.name} está ESGOTADO (Modo 86).`)
          return
        }
        if (catalogProduct?.trackInventory) {
          const availableMillis = getAvailableStockMillis(catalogProduct)
          if (availableMillis !== null && deltaUnits * 1000 > availableMillis) {
            toast.error(
              `Estoque insuficiente para ${catalogProduct.name}. Disponível: ${formatStockLabel(
                Math.max(0, catalogProduct.stockQuantityMillis),
                catalogProduct.unit
              )}.`
            )
            return
          }
        }
      }
      setLocalCart((prev) =>
        prev
          .map((it) =>
            it.localId === localId
              ? { ...it, quantityMillis: it.quantityMillis + deltaUnits * 1000 }
              : it
          )
          .filter((it) => it.quantityMillis > 0)
      )
    },
    [localCart, products, getAvailableStockMillis, formatStockLabel]
  )

  const handleConfirmCancelOrderItem = async () => {
    if (!activeOrder || !cancelItemTarget) return
    if (cancelItemReason.trim().length < 5) {
      toast.error("Informe o motivo do cancelamento (mínimo 5 caracteres).")
      return
    }
    if (!/^\d{4,6}$/.test(cancelItemPin)) {
      toast.error("Informe o PIN de supervisor (4 a 6 dígitos).")
      return
    }
    setCancelingItem(true)
    try {
      const ord = await removeOrderItemExact(
        activeOrder.id,
        cancelItemTarget.itemId,
        {
          reason: cancelItemReason.trim(),
          wasProduced: cancelItemProduced,
          supervisorPin: cancelItemPin,
        }
      )
      setActiveOrder(ord)
      void queryClient.invalidateQueries({ queryKey: ["pdv", "tables"] })
      setCancelItemTarget(null)
      setCancelItemReason("")
      setCancelItemProduced(false)
      setCancelItemPin("")
      toast.success("Item cancelado com registro de auditoria.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao cancelar item.")
      setCancelItemPin("")
    } finally {
      setCancelingItem(false)
    }
  }

  const handleAdjustOrderItemQty = async (itemId: string, nextMillis: number) => {
    if (!activeOrder) return
    try {
      if (nextMillis <= 0) {
        const ord = await removeOrderItemExact(activeOrder.id, itemId)
        setActiveOrder(ord)
        void queryClient.invalidateQueries({ queryKey: ["pdv", "tables"] })
      } else {
        const ord = await pdvApi.updateOrderItem(
          activeOrder.id,
          itemId,
          { quantityMillis: nextMillis },
          { skipAuthRedirect: true }
        )
        setActiveOrder(ord)
        void queryClient.invalidateQueries({ queryKey: ["pdv", "tables"] })
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar item.")
    }
  }

  const handleFireOrderToKds = async () => {
    if (!activeOrder) return
    setSendingToKds(true)
    try {
      const res = await pdvApi.fireOrder(activeOrder.id, { skipAuthRedirect: true })
      setActiveOrder(res.order)
      void queryClient.invalidateQueries({ queryKey: ["pdv", "tables"] })
      if (res.firedCount === 0) {
        toast.info("Nenhum item pendente para enviar à cozinha.")
      } else {
        toast.success("Itens enviados para a cozinha (KDS)!")
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar para cozinha.")
    } finally {
      setSendingToKds(false)
    }
  }

  const handleQuickCpfLookup = async (raw: string) => {
    const clean = raw.replace(/\D/g, "")
    if (clean.length !== 11 || !isValidCPF(clean)) {
      toast.error("CPF inválido.")
      return
    }
    if (!isOnline) {
      toast.info("Offline: CPF será enviado ao concluir para acúmulo diferido.")
      return
    }
    setLoadingWallet(true)
    try {
      const res = await getCashbackWallet(clean)
      setWallet(res)
      if (res.status === "not_found") {
        toast.info("CPF novo! Cadastro rápido disponível no Checkout.")
      } else {
        toast.success(`Cliente identificado: ${res.customer?.nome || "Pontus"}`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao consultar CPF.")
    } finally {
      setLoadingWallet(false)
    }
  }

  const localSubtotalCents = useMemo(
    () =>
      localCart.reduce((sum, it) => {
        const mods = it.modifiers.reduce(
          (mSum, m) => mSum + m.priceDeltaCents * m.quantity,
          0
        )
        return sum + Math.round(((it.unitPriceCents + mods) * it.quantityMillis) / 1000)
      }, 0),
    [localCart]
  )

  const displaySubtotalCents = activeOrder
    ? activeOrder.subtotalCents
    : localSubtotalCents
  const displayDiscountCents = activeOrder ? activeOrder.discountCents : discountCents
  const displayServiceFeeCents = activeOrder ? activeOrder.serviceFeeCents : 0
  const displayTotalCents = activeOrder
    ? Math.max(0, activeOrder.totalCents - activeOrder.paidCents)
    : Math.max(0, localSubtotalCents - discountCents)

  const estimatedEarnCents = useMemo(() => {
    if (!wallet?.modules.cashbackEnabled || !wallet.settings.rateBps) return 0
    return Math.floor((displayTotalCents * wallet.settings.rateBps) / 10000)
  }, [wallet, displayTotalCents])

  const openCheckout = useCallback(() => {
    if (activeCartCount === 0) {
      toast.info("Adicione ao menos um item antes de cobrar.")
      return
    }
    setCheckoutOpen(true)
  }, [activeCartCount])

  const parsedDiscountCents = parseReaisToCents(discountInput)
  const effectivePreviewDiscountCents = activeOrder
    ? parsedDiscountCents
    : Math.min(parsedDiscountCents, localSubtotalCents)
  const appliedDiscountBps =
    displaySubtotalCents > 0
      ? Math.round((effectivePreviewDiscountCents * 10000) / displaySubtotalCents)
      : 0
  const maxOperatorDiscountBps = activeOperator?.maxDiscountBps ?? 0
  const discountExceedsLimit =
    effectivePreviewDiscountCents > 0 && appliedDiscountBps > maxOperatorDiscountBps

  const handleApplyQuickDiscount = async () => {
    const cents = effectivePreviewDiscountCents
    if (discountExceedsLimit) {
      if (!isOnline) {
        toast.error(
          "Desconto acima da sua alçada exige conexão para validar o PIN do supervisor."
        )
        return
      }
      if (discountReasonInput.trim().length < 5) {
        const msg = "Informe o motivo do desconto (mínimo 5 caracteres)."
        setDiscountError(msg)
        toast.error(msg)
        return
      }
      if (!/^\d{4,6}$/.test(discountPinInput)) {
        const msg = "Informe o PIN de supervisor (4 a 6 dígitos)."
        setDiscountError(msg)
        toast.error(msg)
        return
      }
    }
    setDiscountError(null)

    if (activeOrder) {
      try {
        const ord = await pdvApi.applyOrderDiscount(
          activeOrder.id,
          {
            discountCents: cents,
            reason: discountReasonInput.trim() || "Desconto manual rápido",
            ...(discountExceedsLimit && discountPinInput
              ? { supervisorPin: discountPinInput }
              : {}),
          },
          { skipAuthRedirect: true }
        )
        setActiveOrder(ord)
        toast.success("Desconto aplicado!")
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao aplicar desconto."
        setDiscountError(msg)
        toast.error(msg)
        return
      }
    } else {
      if (discountExceedsLimit) {
        setVerifyingDiscountPin(true)
        try {
          await verifySupervisorPinOnly(discountPinInput)
        } catch (err) {
          const msg = err instanceof Error ? err.message : "PIN de supervisor inválido."
          setDiscountError(msg)
          toast.error(msg)
          return
        } finally {
          setVerifyingDiscountPin(false)
        }
      }
      setDiscountCents(cents)
      setDiscountMeta({
        reason: discountReasonInput.trim() || null,
        supervisorPin: discountExceedsLimit ? discountPinInput : null,
      })
      toast.success(`Desconto de ${formatCentsBRL(cents)} aplicado.`)
    }
    setDiscountReasonInput("")
    setDiscountPinInput("")
    setDiscountError(null)
    setDiscountModalOpen(false)
  }

  const handleRemoveQuickDiscount = async () => {
    if (activeOrder) {
      try {
        const ord = await pdvApi.applyOrderDiscount(
          activeOrder.id,
          { discountCents: 0 },
          { skipAuthRedirect: true }
        )
        setActiveOrder(ord)
        toast.success("Desconto removido.")
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao remover desconto.")
        return
      }
    }
    setDiscountInput("0,00")
    setDiscountCents(0)
    setDiscountMeta({ reason: null, supervisorPin: null })
    setDiscountReasonInput("")
    setDiscountPinInput("")
    setDiscountModalOpen(false)
  }

  // Global POS keyboard shortcuts: F2, F4, F6, F9, F10, +, -, Delete, ESC
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (modalOpen) return

      if (e.key === "F2") {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      } else if (e.key === "F4") {
        e.preventDefault()
        setCpfOpen(true)
        window.setTimeout(() => cpfQuickInputRef.current?.focus(), 40)
      } else if (e.key === "F6") {
        e.preventDefault()
        router.push("/pdv/mesas")
      } else if (e.key === "F9") {
        e.preventDefault()
        if (activeCartCount > 0) {
          setDiscountInput(
            displayDiscountCents > 0
              ? (displayDiscountCents / 100).toFixed(2).replace(".", ",")
              : ""
          )
          setDiscountModalOpen(true)
        }
      } else if (e.key === "F10") {
        e.preventDefault()
        openCheckout()
      } else if (e.key === "Escape") {
        if (search) {
          setSearch("")
        } else if (cpfOpen) {
          setCpfOpen(false)
        }
      } else if (
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !activeOrder &&
        localCart.length > 0
      ) {
        const targetItem =
          localCart[selectedCartIdx] ?? localCart[localCart.length - 1]
        if (!targetItem) return
        if (e.key === "+" || e.key === "=") {
          e.preventDefault()
          handleAdjustLocalQty(targetItem.localId, 1)
        } else if (e.key === "-") {
          e.preventDefault()
          handleAdjustLocalQty(targetItem.localId, -1)
        } else if (e.key === "Delete") {
          e.preventDefault()
          setLocalCart((prev) =>
            prev.filter((it) => it.localId !== targetItem.localId)
          )
        }
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [
    modalOpen,
    router,
    activeCartCount,
    displayDiscountCents,
    openCheckout,
    search,
    cpfOpen,
    activeOrder,
    localCart,
    selectedCartIdx,
    handleAdjustLocalQty,
  ])

  const editingItem = useMemo(
    () =>
      editingCartItemId
        ? localCart.find((it) => it.localId === editingCartItemId) ?? null
        : null,
    [editingCartItemId, localCart]
  )

  // Block sales when Cash Shift is closed (Poka-Yoke #1)
  if (isShiftLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!activeShift && !orderIdParam) {
    return <CashClosedGate />
  }

  return (
    <div
      className={`flex h-full w-full flex-col overflow-hidden transition-colors md:flex-row ${
        scanFlash === "ok"
          ? "ring-4 ring-inset ring-success/60"
          : scanFlash === "error"
            ? "ring-4 ring-inset ring-destructive/60"
            : ""
      }`}
    >
      {/* LEFT 63%: Search + Category Tabs + Product Grid */}
      <section className="flex min-h-0 flex-1 flex-col border-b bg-background md:w-[63%] md:flex-none md:border-r md:border-b-0">
        {/* Search Bar + HID Ready + View Toggle */}
        <div className="flex shrink-0 items-center gap-2 border-b bg-card px-3 py-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              data-allow-barcode="true"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && /^\d{4,14}$/.test(search.trim())) {
                  handleBarcodeScan(search)
                }
              }}
              placeholder="Buscar produto, código ou bipar EAN..."
              className="h-12 pr-20 pl-9 text-sm"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Limpar busca"
                className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline">
                F2
              </kbd>
            )}
          </div>

          <span
            title="Leitor USB HID ativo"
            className="hidden h-12 shrink-0 items-center gap-1.5 rounded-xl border border-success/30 bg-success/10 px-3 text-[11px] font-bold text-success lg:flex"
          >
            <Barcode className="h-4 w-4" />
            HID Ready
          </span>

          <button
            type="button"
            onClick={() => setShowPhotos((v) => !v)}
            title={showPhotos ? "Modo compacto" : "Modo com fotos"}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {showPhotos ? <Grid2x2 className="h-5 w-5" /> : <ImageIcon className="h-5 w-5" />}
          </button>
        </div>

        {/* Scrollable Category Tabs (h-12) */}
        <div className="flex h-14 shrink-0 items-center gap-2 overflow-x-auto border-b bg-card/70 px-3 py-1">
          <button
            type="button"
            onClick={() => setSelectedCategoryId("all")}
            className={`flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-4 text-sm font-bold transition-colors ${
              selectedCategoryId === "all"
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "bg-card text-foreground hover:bg-muted"
            }`}
          >
            <Star className="h-4 w-4" />
            Todos
          </button>
          {categories.map((cat) => {
            const active = selectedCategoryId === cat.id
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`flex h-11 shrink-0 items-center rounded-xl border px-4 text-sm font-semibold transition-colors ${
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "bg-card text-foreground hover:bg-muted"
                }`}
              >
                {cat.name}
              </button>
            )
          })}
        </div>

        {/* Product Grid */}
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {isCatalogLoading ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="h-32 animate-pulse rounded-2xl border bg-card"
                />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center">
              <p className="font-heading text-lg font-bold text-foreground">
                Nenhum produto encontrado
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {products.length === 0
                  ? "Cadastre itens em Admin → Cardápio PDV para começar a vender."
                  : "Tente outro termo ou categoria."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
              {filteredProducts.map((product) => {
                const catInfo = product.categoryId
                  ? categoryMap.get(product.categoryId)
                  : undefined
                const barColor = getCategoryAccentColor(
                  catInfo?.color,
                  catInfo?.idx ?? 0
                )
                const hasMods = productHasModifiers(product)
                const isOutOfStock =
                  product.trackInventory &&
                  !activeOrder &&
                  (getAvailableStockMillis(product) ?? 1) <= 0
                const unavailable = !product.isAvailable || isOutOfStock

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => handleProductTap(product)}
                    className={`group relative flex min-h-[112px] flex-col overflow-hidden rounded-2xl border bg-card text-left shadow-xs transition-all active:scale-[0.98] ${
                      unavailable
                        ? "cursor-not-allowed opacity-45"
                        : "hover:border-primary/50 hover:shadow-md"
                    }`}
                  >
                    {showPhotos && product.imageUrl ? (
                      <div className="relative h-20 w-full overflow-hidden bg-muted">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          className="h-full w-full object-cover transition-transform group-hover:scale-105"
                          loading="lazy"
                        />
                        {unavailable && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs font-extrabold tracking-wider text-white">
                            ESGOTADO
                          </span>
                        )}
                      </div>
                    ) : (
                      <div
                        className="h-2.5 w-full shrink-0"
                        style={{
                          backgroundColor: unavailable ? "#94A3B8" : barColor,
                        }}
                      />
                    )}

                    <div className="flex flex-1 flex-col justify-between gap-1.5 p-3">
                      <div>
                        <p className="line-clamp-2 text-sm font-bold leading-tight text-foreground">
                          {product.shortName || product.name}
                        </p>
                        {unavailable && (!showPhotos || !product.imageUrl) && (
                          <Badge
                            variant="destructive"
                            className="mt-1 px-1.5 py-0 text-[10px]"
                          >
                            {!product.isAvailable ? "ESGOTADO" : "SEM ESTOQUE"}
                          </Badge>
                        )}
                        {product.trackInventory && !unavailable && (
                          <Badge
                            variant="outline"
                            className={`mt-1 mr-1 px-1.5 py-0 text-[10px] tabular-nums ${
                              product.stockQuantityMillis <= product.minStockMillis
                                ? "border-amber-400 text-amber-700 dark:text-amber-300"
                                : "border-primary/30 text-primary"
                            }`}
                          >
                            Est.: {formatStockLabel(product.stockQuantityMillis, product.unit)}
                          </Badge>
                        )}
                        {isFractionalUnit(product.unit) && !unavailable && (
                          <Badge
                            variant="outline"
                            className="mt-1 mr-1 px-1.5 py-0 text-[10px] text-muted-foreground"
                          >
                            {product.unit}
                          </Badge>
                        )}
                        {hasMods && !unavailable && (
                          <span className="mt-0.5 inline-block text-[11px] font-medium text-muted-foreground">
                            + opções
                          </span>
                        )}
                      </div>
                      <p className="font-heading text-base font-bold tabular-nums text-primary">
                        {formatCentsBRL(product.priceCents)}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* RIGHT 37%: Channel + Pontus CPF Strip + Cart + Giant COBRAR [F10] */}
      <aside className="flex min-h-0 flex-1 flex-col bg-card md:w-[37%] md:flex-none">
        {/* Channel Selector & Clear */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
          {activeOrder ? (
            <div className="flex min-w-0 items-center gap-2">
              <Badge className="bg-primary text-primary-foreground">
                {CHANNEL_LABEL[activeOrder.channel] ?? activeOrder.channel} #
                {activeOrder.orderNumber}
              </Badge>
              {activeOrder.customerLabel && (
                <span className="truncate text-xs font-semibold text-foreground">
                  {activeOrder.customerLabel}
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1">
              {(["counter", "takeout", "delivery"] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannel(ch)}
                  className={`h-9 rounded-lg px-2.5 text-xs font-bold transition-colors ${
                    channel === ch
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/60 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {CHANNEL_LABEL[ch]}
                </button>
              ))}
            </div>
          )}

          {activeOrder ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => router.push("/pdv")}
              className="h-9 text-xs"
            >
              Sair da mesa
            </Button>
          ) : (
            localCart.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setLocalCart([])
                  setDiscountCents(0)
                  setDiscountMeta({ reason: null, supervisorPin: null })
                }}
                className="h-9 text-xs text-destructive hover:text-destructive"
              >
                Limpar
              </Button>
            )
          )}
        </div>

        {/* Pontus CPF Quick Strip [F4] */}
        <div className="shrink-0 border-b px-3 py-2">
          {!cpfOpen && !wallet ? (
            <button
              type="button"
              onClick={() => {
                setCpfOpen(true)
                window.setTimeout(() => cpfQuickInputRef.current?.focus(), 40)
              }}
              className="flex h-12 w-full items-center justify-between rounded-xl border border-dashed border-accent/50 bg-accent/5 px-3 text-left transition-colors hover:bg-accent/10"
            >
              <span className="flex items-center gap-2 text-xs font-bold text-[#C25614] dark:text-accent">
                <Sparkles className="h-4 w-4" />
                Identificar Cliente Pontus (CPF)
              </span>
              <kbd className="hidden rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline">
                F4
              </kbd>
            </button>
          ) : wallet && wallet.status !== "not_found" ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 truncate text-xs font-bold text-foreground">
                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-primary" />
                  {wallet.customer?.nome || "Cliente Pontus"}
                </p>
                <p className="text-[11px] font-semibold tabular-nums text-[#C25614] dark:text-accent">
                  {wallet.modules.cashbackEnabled
                    ? `Cashback: ${formatCentsBRL(wallet.availableCents)}`
                    : ""}
                  {wallet.modules.cashbackEnabled && wallet.modules.loyaltyEnabled
                    ? " • "
                    : ""}
                  {wallet.modules.loyaltyEnabled
                    ? `${wallet.pointsAvailable} pts`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWallet(null)
                  setCpfInput("")
                  setCpfOpen(false)
                }}
                aria-label="Remover cliente"
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex gap-1.5">
              <Input
                ref={cpfQuickInputRef}
                value={cpfInput}
                inputMode="numeric"
                placeholder="CPF 000.000.000-00"
                onChange={(e) => {
                  const f = formatCPF(e.target.value)
                  setCpfInput(f)
                  if (f.replace(/\D/g, "").length === 11) {
                    void handleQuickCpfLookup(f)
                  }
                }}
                className="h-11 flex-1 tabular-nums"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loadingWallet}
                onClick={() => void handleQuickCpfLookup(cpfInput)}
                className="h-11 px-3"
              >
                {loadingWallet ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "OK"
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setCpfOpen(false)}
                className="h-11 px-2"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        {/* Cart Items (independent scroll) */}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {loadingOrder ? (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Carregando pedido...
            </div>
          ) : activeOrder ? (
            (activeOrder.items ?? []).filter((i) => !i.canceledAt).length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-muted-foreground">
                <ShoppingCart className="mb-2 h-8 w-8 opacity-40" />
                <p className="text-sm font-medium">Toque nos produtos para lançar</p>
              </div>
            ) : (
              <div className="space-y-2">
                {(activeOrder.items ?? [])
                  .filter((i) => !i.canceledAt)
                  .map((item) => {
                    const isSentToKitchen = item.kdsStatus !== "pending"
                    const itemProduct = item.productId
                      ? products.find((p) => p.id === item.productId)
                      : undefined
                    const itemUnavailable = Boolean(itemProduct && !itemProduct.isAvailable)
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border bg-background p-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-foreground">
                              <span className="tabular-nums">
                                {formatQty(item.quantityMillis)}x
                              </span>{" "}
                              {item.productNameSnapshot}
                            </p>
                            {itemUnavailable && (
                              <Badge
                                variant="destructive"
                                className="mt-0.5 px-1.5 py-0 text-[10px]"
                              >
                                ESGOTADO
                              </Badge>
                            )}
                            {(item.modifiers ?? []).length > 0 && (
                              <p className="text-[11px] text-muted-foreground">
                                {(item.modifiers ?? [])
                                  .map((m) => m.nameSnapshot)
                                  .join(", ")}
                              </p>
                            )}
                            {item.notes && (
                              <p className="text-[11px] font-semibold uppercase text-[#C25614] dark:text-accent">
                                » {item.notes}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 font-heading text-sm font-bold tabular-nums text-foreground">
                            {formatCentsBRL(item.lineTotalCents)}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between">
                          {isSentToKitchen ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setCancelItemReason("")
                                setCancelItemProduced(false)
                                setCancelItemPin("")
                                setCancelItemTarget({
                                  itemId: item.id,
                                  productName: item.productNameSnapshot,
                                })
                              }}
                              className="h-9 gap-1.5 border-destructive/40 text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Cancelar Item
                            </Button>
                          ) : (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleAdjustOrderItemQty(
                                    item.id,
                                    item.quantityMillis - 1000
                                  )
                                }
                                aria-label="Diminuir"
                                className="flex h-11 w-11 items-center justify-center rounded-xl border bg-card hover:bg-muted"
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <span className="w-8 text-center text-sm font-bold tabular-nums">
                                {formatQty(item.quantityMillis)}
                              </span>
                              <button
                                type="button"
                                disabled={itemUnavailable}
                                onClick={() =>
                                  void handleAdjustOrderItemQty(
                                    item.id,
                                    item.quantityMillis + 1000
                                  )
                                }
                                aria-label="Aumentar"
                                className="flex h-11 w-11 items-center justify-center rounded-xl border bg-card hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                          <Badge variant="outline" className="text-[10px]">
                            {KDS_ITEM_STATUS_LABEL[item.kdsStatus] ?? item.kdsStatus}
                          </Badge>
                        </div>
                      </div>
                    )
                  })}
              </div>
            )
          ) : localCart.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-muted-foreground">
              <ShoppingCart className="mb-2 h-8 w-8 opacity-40" />
              <p className="text-sm font-medium">Carrinho vazio</p>
              <p className="mt-1 text-xs">Toque em um produto ou bipe um código de barras</p>
            </div>
          ) : (
            <div className="space-y-2">
              {localCart.map((item, idx) => {
                const modSum = item.modifiers.reduce(
                  (s, m) => s + m.priceDeltaCents * m.quantity,
                  0
                )
                const lineCents = Math.round(
                  ((item.unitPriceCents + modSum) * item.quantityMillis) / 1000
                )
                const prod = products.find((p) => p.id === item.productId)
                const itemUnavailable = Boolean(prod && !prod.isAvailable)
                const selected = idx === selectedCartIdx
                return (
                  <div
                    key={item.localId}
                    onClick={() => setSelectedCartIdx(idx)}
                    className={`rounded-xl border p-2.5 transition-colors ${
                      selected
                        ? "border-primary/50 bg-primary/5"
                        : "bg-background"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-foreground">
                          <span className="tabular-nums">
                            {formatQty(item.quantityMillis)}x
                          </span>{" "}
                          {item.productName}
                        </p>
                        {itemUnavailable && (
                          <Badge
                            variant="destructive"
                            className="mt-0.5 px-1.5 py-0 text-[10px]"
                          >
                            ESGOTADO
                          </Badge>
                        )}
                        {item.modifiers.length > 0 && (
                          <p className="text-[11px] text-muted-foreground">
                            {item.modifiers
                              .map((m) =>
                                m.quantity > 1
                                  ? `${m.quantity}x ${m.nameSnapshot}`
                                  : m.nameSnapshot
                              )
                              .join(", ")}
                          </p>
                        )}
                        {item.notes && (
                          <p className="text-[11px] font-semibold uppercase text-[#C25614] dark:text-accent">
                            » {item.notes}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-heading text-sm font-bold tabular-nums text-foreground">
                        {formatCentsBRL(lineCents)}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleAdjustLocalQty(item.localId, -1)
                          }}
                          aria-label="Diminuir quantidade"
                          className="flex h-11 w-11 items-center justify-center rounded-xl border bg-card hover:bg-muted"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="min-w-[3.25rem] whitespace-nowrap px-1 text-center text-sm font-bold tabular-nums">
                          {formatQty(item.quantityMillis)}
                        </span>
                        <button
                          type="button"
                          disabled={itemUnavailable}
                          onClick={(e) => {
                            e.stopPropagation()
                            handleAdjustLocalQty(item.localId, 1)
                          }}
                          aria-label="Aumentar quantidade"
                          className="flex h-11 w-11 items-center justify-center rounded-xl border bg-card hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        {prod && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setEditingCartItemId(item.localId)
                              setCustomizingProduct(prod)
                            }}
                            aria-label="Editar item"
                            className="flex h-10 w-10 items-center justify-center rounded-lg border bg-card text-muted-foreground hover:text-foreground"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setLocalCart((prev) =>
                              prev.filter((x) => x.localId !== item.localId)
                            )
                          }}
                          aria-label="Remover item"
                          className="flex h-10 w-10 items-center justify-center rounded-lg border bg-card text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Footer Totals + Giant Orange COBRAR [F10] */}
        <div className="shrink-0 space-y-2 border-t bg-card p-3">
          {activeOrder && (
            <Button
              type="button"
              variant="outline"
              disabled={sendingToKds}
              onClick={() => void handleFireOrderToKds()}
              className="h-11 w-full font-bold"
            >
              {sendingToKds ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-2 h-4 w-4 text-primary" />
              )}
              Enviar Pendentes p/ Cozinha (KDS)
            </Button>
          )}

          <div className="space-y-1 text-xs">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="tabular-nums">Subtotal ({activeCartCount} item(ns))</span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatCentsBRL(displaySubtotalCents)}
              </span>
            </div>
            {displayDiscountCents > 0 && (
              <div className="flex items-center justify-between text-destructive">
                <span>Desconto</span>
                <span className="font-semibold tabular-nums">
                  -{formatCentsBRL(displayDiscountCents)}
                </span>
              </div>
            )}
            {displayServiceFeeCents > 0 && (
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Taxa de Serviço</span>
                <span className="font-semibold tabular-nums text-foreground">
                  {formatCentsBRL(displayServiceFeeCents)}
                </span>
              </div>
            )}
            {estimatedEarnCents > 0 && (
              <div className="flex items-center justify-between text-[#C25614] dark:text-accent">
                <span>Previsão ganho Pontus</span>
                <span className="font-bold tabular-nums">
                  +{formatCentsBRL(estimatedEarnCents)} cashback
                </span>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={activeCartCount === 0}
              onClick={() => {
                setDiscountInput(
                  displayDiscountCents > 0
                    ? (displayDiscountCents / 100).toFixed(2).replace(".", ",")
                    : ""
                )
                setDiscountModalOpen(true)
              }}
              title="Desconto rápido (F9)"
              className="flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-2xl border bg-background text-xs font-bold text-foreground transition-colors hover:bg-muted disabled:opacity-40"
            >
              <Percent className="h-4 w-4 text-primary" />
              <span className="mt-0.5 text-[10px]">F9</span>
            </button>

            <Button
              type="button"
              disabled={activeCartCount === 0}
              onClick={openCheckout}
              className="h-16 flex-1 rounded-2xl bg-accent font-heading text-xl font-bold text-white shadow-md transition-all hover:bg-accent/90 active:scale-[0.99] disabled:opacity-50"
            >
              <span className="tabular-nums">
                COBRAR {formatCentsBRL(displayTotalCents)}
              </span>
              <kbd className="ml-2 hidden rounded bg-white/20 px-1.5 py-0.5 font-mono text-[11px] sm:inline">
                F10
              </kbd>
            </Button>
          </div>
        </div>
      </aside>

      {/* Tela 2 — Customization Modal */}
      <CustomizationModal
        open={Boolean(customizingProduct)}
        product={customizingProduct}
        allModifierGroups={catalog.modifierGroups ?? []}
        maxAllowedQuantity={
          customizingProduct?.trackInventory && !activeOrder
            ? (() => {
                const avail = getAvailableStockMillis(customizingProduct, editingCartItemId)
                return avail !== null ? avail / 1000 : null
              })()
            : null
        }
        initialSelection={
          editingItem
            ? (() => {
                const editProd = products.find((p) => p.id === editingItem.productId)
                const isFrac = isFractionalUnit(editProd?.unit)
                const rawQty = editingItem.quantityMillis / 1000
                return {
                  quantity: isFrac ? rawQty : Math.max(1, Math.round(rawQty)),
                  modifiers: editingItem.modifiers,
                  notes: editingItem.notes,
                }
              })()
            : null
        }
        onClose={() => {
          setCustomizingProduct(null)
          setEditingCartItemId(null)
        }}
        onConfirm={handleCustomizationConfirm}
      />

      {/* Tela 4 — Unified Checkout Modal */}
      <CheckoutModal
        open={checkoutOpen}
        onOpenChange={setCheckoutOpen}
        existingOrder={activeOrder}
        localItems={localCart}
        channel={channel}
        discountCents={discountCents}
        discountReason={discountMeta.reason}
        discountSupervisorPin={discountMeta.supervisorPin}
        initialCpf={cpfInput}
        initialWallet={wallet}
        onSuccess={(info) => {
          setLocalCart([])
          setDiscountCents(0)
          setDiscountMeta({ reason: null, supervisorPin: null })
          setWallet(null)
          setCpfInput("")
          setCpfOpen(false)
          if (activeOrder) {
            setActiveOrder(null)
            setActiveOrderId(null)
            void queryClient.invalidateQueries({ queryKey: ["pdv", "tables"] })
            router.push("/pdv")
          }
          void refreshCatalog()
          const changeMsg =
            info.changeCents > 0
              ? ` • Troco: ${formatCentsBRL(info.changeCents)}`
              : ""
          if (!info.offlineQueued) {
            if (info.isPartial) {
              toast.success(
                `Pagamento parcial de ${formatCentsBRL(info.paidCents ?? 0)} registrado no Pedido #${info.orderNumber}!`
              )
            } else {
              toast.success(
                `Venda #${info.orderNumber} concluída!${changeMsg}`
              )
            }
          }
        }}
      />

      {/* Quick Manual Discount [F9] */}
      <Dialog
        open={discountModalOpen}
        onOpenChange={(open) => {
          setDiscountModalOpen(open)
          if (!open) setDiscountError(null)
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-heading">Desconto Rápido [F9]</DialogTitle>
            <DialogDescription>
              Informe o valor do desconto em reais para este pedido.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              inputMode="decimal"
              value={discountInput}
              onChange={(e) => setDiscountInput(e.target.value)}
              placeholder="0,00"
              className="h-14 font-heading text-2xl font-bold tabular-nums"
            />
            {effectivePreviewDiscountCents > 0 && (
              <p className="text-xs text-muted-foreground tabular-nums">
                Equivalente a{" "}
                <strong>{(appliedDiscountBps / 100).toFixed(2).replace(".", ",")}%</strong>{" "}
                (sua alçada: {(maxOperatorDiscountBps / 100).toFixed(2).replace(".", ",")}%)
              </p>
            )}

            {discountExceedsLimit && (
              <div className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                  {!isOnline
                    ? "Desconto acima da sua alçada exige conexão para validar o PIN do supervisor."
                    : "Acima da sua alçada: informe motivo e PIN do supervisor."}
                </p>
                {isOnline && (
                  <>
                    <div className="space-y-1">
                      <Label htmlFor="discount-reason" className="text-xs">
                        Motivo (mínimo 5 caracteres)
                      </Label>
                      <Input
                        id="discount-reason"
                        value={discountReasonInput}
                        onChange={(e) => setDiscountReasonInput(e.target.value)}
                        placeholder="Ex.: cortesia autorizada"
                        className="h-10 bg-background"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="discount-pin" className="text-xs">
                        PIN Supervisor (4–6 dígitos)
                      </Label>
                      <Input
                        id="discount-pin"
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={discountPinInput}
                        onChange={(e) => {
                          setDiscountPinInput(e.target.value.replace(/\D/g, ""))
                          if (discountError) setDiscountError(null)
                        }}
                        placeholder="••••"
                        className="h-10 bg-background tracking-widest tabular-nums"
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            {discountError && (
              <p
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive"
              >
                {discountError}
              </p>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleRemoveQuickDiscount()}
              className="h-12 flex-1"
            >
              Remover
            </Button>
            <Button
              type="button"
              disabled={(discountExceedsLimit && !isOnline) || verifyingDiscountPin}
              onClick={() => void handleApplyQuickDiscount()}
              className="h-12 flex-1 font-bold"
            >
              {verifyingDiscountPin ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Validando...
                </>
              ) : (
                "Aplicar"
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Cancel Kitchen-Sent Item Modal (P1-22-FE) */}
      <Dialog
        open={Boolean(cancelItemTarget)}
        onOpenChange={(open) => !open && setCancelItemTarget(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-heading text-destructive">
              Cancelar Item Enviado
            </DialogTitle>
            <DialogDescription>
              {cancelItemTarget?.productName} já foi enviado à cozinha. Informe o motivo e o PIN
              de supervisor.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="cancel-item-reason">Motivo (mínimo 5 caracteres)</Label>
              <Textarea
                id="cancel-item-reason"
                value={cancelItemReason}
                onChange={(e) => setCancelItemReason(e.target.value)}
                placeholder="Ex.: cliente desistiu do prato..."
                rows={2}
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <Checkbox
                checked={cancelItemProduced}
                onCheckedChange={(v) => setCancelItemProduced(Boolean(v))}
              />
              <span>Já produzido na cozinha?</span>
            </label>
            <div className="space-y-1">
              <Label htmlFor="cancel-item-pin">PIN Supervisor (4–6 dígitos)</Label>
              <Input
                id="cancel-item-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={cancelItemPin}
                onChange={(e) => setCancelItemPin(e.target.value.replace(/\D/g, ""))}
                placeholder="••••"
                className="h-11 tracking-widest tabular-nums"
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={cancelingItem}
                onClick={() => setCancelItemTarget(null)}
                className="h-11 flex-1"
              >
                Voltar
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={cancelingItem}
                onClick={() => void handleConfirmCancelOrderItem()}
                className="h-11 flex-1 font-bold"
              >
                {cancelingItem ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : null}
                Confirmar Cancelamento
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
