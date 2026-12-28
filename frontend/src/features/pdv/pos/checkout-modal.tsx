"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  Banknote,
  Check,
  CreditCard,
  Gift,
  Landmark,
  Loader2,
  Printer,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  Utensils,
  Wallet,
  WifiOff,
  X,
} from "lucide-react"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { formatCPF, isValidCPF } from "@/lib/masks"
import {
  getCashbackWallet,
  requestCashbackPin,
  type CashbackWallet,
} from "@/features/cashback/cashback.api"
import { pdvApi, formatCentsBRL, parseReaisToCents } from "../pdv.api"
import type { PdvOrder, PdvOrderChannel, PdvPaymentMethod } from "../pdv.types"
import { enqueuePendingOp } from "../lib/offline-store"
import { printCustomerReceipt } from "../lib/print-transport"
import {
  checkoutOrderExact,
  computeSmartCashBills,
  PAYMENT_METHOD_LABEL,
  safeUuid,
} from "./pdv-order-actions"
import { usePdv } from "./pdv-context"
import type { SelectedModifierEntry } from "./customization-modal"

export interface LocalCartItemForCheckout {
  localId: string
  productId: string
  productName: string
  unitPriceCents: number
  quantityMillis: number
  loyaltyEligible: boolean
  notes: string
  modifiers: SelectedModifierEntry[]
}

interface PaymentEntry {
  id: string
  method: Exclude<PdvPaymentMethod, "cashback">
  amountCents: number
  tenderedCents: number
}

interface CheckoutModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Pedido já persistido no backend (ex.: Mesa/Comanda) */
  existingOrder?: PdvOrder | null
  /** Carrinho local (ex.: Balcão rápido / offline) */
  localItems?: LocalCartItemForCheckout[]
  channel?: PdvOrderChannel
  discountCents?: number
  discountReason?: string | null
  discountSupervisorPin?: string | null
  initialCpf?: string
  initialWallet?: CashbackWallet | null
  onSuccess: (info: {
    orderNumber: number
    changeCents: number
    offlineQueued?: boolean
    isPartial?: boolean
    paidCents?: number
    loyaltyEarnedPoints?: number
    cashbackEarnedCents?: number
    cashbackRedeemedCents?: number
  }) => void
}

const PAYMENT_TILES: Array<{
  key: Exclude<PdvPaymentMethod, "cashback">
  shortcut: string
  label: string
  icon: typeof Banknote
}> = [
  { key: "cash", shortcut: "1", label: "Dinheiro", icon: Banknote },
  { key: "pix_static", shortcut: "2", label: "Pix", icon: QrCode },
  { key: "debit_card", shortcut: "3", label: "Débito", icon: CreditCard },
  { key: "credit_card", shortcut: "4", label: "Crédito", icon: Landmark },
  { key: "voucher_meal", shortcut: "5", label: "VR/VA", icon: Utensils },
  { key: "other", shortcut: "6", label: "Outros", icon: Wallet },
]

export function CheckoutModal({
  open,
  onOpenChange,
  existingOrder,
  localItems = [],
  channel = "counter",
  discountCents = 0,
  discountReason = null,
  discountSupervisorPin = null,
  initialCpf = "",
  initialWallet = null,
  onSuccess,
}: CheckoutModalProps) {
  const {
    tenantId,
    tenantName,
    activeTerminal,
    activeShift,
    isOnline,
    refreshPendingOps,
    refreshShift,
  } = usePdv()

  // Idempotency key locked when modal opens / first click
  const idempotencyKeyRef = useRef<string>("")
  const submittingRef = useRef(false)
  const cpfInputRef = useRef<HTMLInputElement | null>(null)

  const [cpf, setCpf] = useState("")
  const [wallet, setWallet] = useState<CashbackWallet | null>(null)
  const [loadingWallet, setLoadingWallet] = useState(false)
  const [walletError, setWalletError] = useState<string | null>(null)
  const [customerName, setCustomerName] = useState("")
  const [lgpdConsent, setLgpdConsent] = useState(false)

  const [redeemEnabled, setRedeemEnabled] = useState(false)
  const [redeemInput, setRedeemInput] = useState("")
  const [hybridChoice, setHybridChoice] = useState<"cashback" | "points">("cashback")
  const [otpPin, setOtpPin] = useState("")
  const [otpSentInfo, setOtpSentInfo] = useState<string | null>(null)
  const [requestingOtp, setRequestingOtp] = useState(false)

  const [selectedMethod, setSelectedMethod] =
    useState<Exclude<PdvPaymentMethod, "cashback">>("cash")
  const [amountInput, setAmountInput] = useState("")
  const [payments, setPayments] = useState<PaymentEntry[]>([])
  const [receiptMode, setReceiptMode] = useState<"print" | "none">("print")
  const [submitting, setSubmitting] = useState(false)

  const grossSubtotalCents = useMemo(() => {
    if (existingOrder) {
      return existingOrder.subtotalCents
    }
    return localItems.reduce((sum, it) => {
      const mods = it.modifiers.reduce(
        (mSum, m) => mSum + m.priceDeltaCents * m.quantity,
        0
      )
      const lineUnit = it.unitPriceCents + mods
      return sum + Math.round((lineUnit * it.quantityMillis) / 1000)
    }, 0)
  }, [existingOrder, localItems])

  const effectiveDiscountCents = existingOrder
    ? existingOrder.discountCents
    : discountCents
  const serviceFeeCents = existingOrder ? existingOrder.serviceFeeCents : 0
  const deliveryFeeCents = existingOrder ? existingOrder.deliveryFeeCents : 0
  const alreadyPaidCents = existingOrder ? existingOrder.paidCents : 0

  const baseOrderTotalCents = Math.max(
    0,
    grossSubtotalCents -
      effectiveDiscountCents +
      serviceFeeCents +
      deliveryFeeCents -
      alreadyPaidCents
  )

  const eligibleLoyaltyCents = useMemo(() => {
    if (existingOrder) {
      return Math.max(0, existingOrder.eligibleLoyaltyCents ?? 0)
    }
    const rawEligible = localItems.reduce((sum, it) => {
      if (!it.loyaltyEligible) return sum
      const mods = it.modifiers.reduce(
        (mSum, m) => mSum + m.priceDeltaCents * m.quantity,
        0
      )
      return sum + Math.round(((it.unitPriceCents + mods) * it.quantityMillis) / 1000)
    }, 0)
    if (grossSubtotalCents <= 0 || rawEligible <= 0) return 0
    const propDiscount = Math.round(
      (effectiveDiscountCents * rawEligible) / grossSubtotalCents
    )
    return Math.max(0, rawEligible - propDiscount)
  }, [existingOrder, localItems, grossSubtotalCents, effectiveDiscountCents])

  const paidByEntriesCents = useMemo(
    () => payments.reduce((sum, p) => sum + p.amountCents, 0),
    [payments]
  )

  const isPartialPayment = Boolean(
    existingOrder &&
      paidByEntriesCents > 0 &&
      paidByEntriesCents < baseOrderTotalCents
  )

  const cashbackAllowedOnline = Boolean(
    isOnline &&
      !isPartialPayment &&
      wallet?.modules.cashbackEnabled &&
      wallet.availableCents > 0 &&
      wallet.status !== "not_found"
  )

  const maxRedeemCents = useMemo(() => {
    if (!cashbackAllowedOnline || !wallet) return 0
    const minOrder = wallet.settings.minOrderForRedemptionCents ?? 0
    if (eligibleLoyaltyCents < minOrder) return 0
    const maxPercentCap = Math.floor(
      (eligibleLoyaltyCents * (wallet.settings.maxRedemptionPercentBps ?? 10000)) /
        10000
    )
    const rawMax = Math.max(
      0,
      Math.min(wallet.availableCents, maxPercentCap, baseOrderTotalCents)
    )
    const minRedemption = wallet.settings.minRedemptionCents ?? 0
    if (rawMax < minRedemption) return 0
    return rawMax
  }, [cashbackAllowedOnline, wallet, eligibleLoyaltyCents, baseOrderTotalCents])

  const appliedRedeemCents = useMemo(() => {
    if (!redeemEnabled || !cashbackAllowedOnline || maxRedeemCents <= 0) return 0
    const parsed = parseReaisToCents(redeemInput)
    if (parsed <= 0) return 0
    return Math.min(parsed, maxRedeemCents)
  }, [redeemEnabled, cashbackAllowedOnline, maxRedeemCents, redeemInput])

  const netDueCents = Math.max(0, baseOrderTotalCents - appliedRedeemCents)

  const requiresOtp = Boolean(
    appliedRedeemCents > 0 &&
      wallet?.settings.requirePinAboveCents !== null &&
      wallet?.settings.requirePinAboveCents !== undefined &&
      appliedRedeemCents >= wallet.settings.requirePinAboveCents
  )

  const remainingCents = Math.max(0, netDueCents - paidByEntriesCents)
  const overpaidCents = Math.max(0, paidByEntriesCents - netDueCents)
  const canSubmitPartial = Boolean(
    existingOrder &&
      paidByEntriesCents > 0 &&
      paidByEntriesCents < netDueCents &&
      overpaidCents === 0
  )

  const cleanCpfDigits = cpf.replace(/\D/g, "")
  const hasValidCpfEntered = cleanCpfDigits.length === 11 && isValidCPF(cleanCpfDigits)
  const showInlineLgpd = Boolean(
    hasValidCpfEntered && (!isOnline || wallet?.status === "not_found")
  )

  const changeFromEntriesCents = useMemo(
    () =>
      payments.reduce(
        (sum, p) =>
          p.method === "cash" && p.tenderedCents > p.amountCents
            ? sum + (p.tenderedCents - p.amountCents)
            : sum,
        0
      ),
    [payments]
  )

  // Live preview of cash tendered in current input (for fast 1-click checkout)
  const currentInputCents = parseReaisToCents(amountInput)
  const projectedCashChange =
    selectedMethod === "cash" && remainingCents > 0 && currentInputCents > remainingCents
      ? currentInputCents - remainingCents
      : 0

  const isSuspiciousChange =
    selectedMethod === "cash" &&
    remainingCents > 0 &&
    currentInputCents > 0 &&
    (currentInputCents > remainingCents * 10 ||
      currentInputCents - remainingCents > 50000)

  const totalChangeDisplay =
    payments.length > 0 && remainingCents === 0
      ? changeFromEntriesCents
      : changeFromEntriesCents + projectedCashChange

  const smartBills = useMemo(
    () => computeSmartCashBills(remainingCents),
    [remainingCents]
  )

  // Reset state whenever modal opens
  useEffect(() => {
    if (!open) return
    idempotencyKeyRef.current = safeUuid()
    submittingRef.current = false
    setCpf(initialCpf)
    setWallet(initialWallet)
    setWalletError(null)
    setCustomerName("")
    setLgpdConsent(false)
    setRedeemEnabled(false)
    setRedeemInput("")
    setOtpPin("")
    setOtpSentInfo(null)
    setSelectedMethod("cash")
    setPayments([])
    setAmountInput("")
    setSubmitting(false)
  }, [open, initialCpf, initialWallet])

  // Keep default payment input aligned with remaining amount when empty or switching method
  useEffect(() => {
    if (!open) return
    if (remainingCents > 0 && payments.length === 0 && !amountInput) {
      setAmountInput((remainingCents / 100).toFixed(2).replace(".", ","))
    }
  }, [open, remainingCents, payments.length, amountInput])

  // Ensure redemption turns off immediately if going offline or switching to partial payment
  useEffect(() => {
    if ((!isOnline || isPartialPayment) && redeemEnabled) {
      setRedeemEnabled(false)
      setRedeemInput("")
    }
  }, [isOnline, isPartialPayment, redeemEnabled])

  const handleLookupCpf = useCallback(async (rawCpf: string) => {
    const clean = rawCpf.replace(/\D/g, "")
    if (clean.length !== 11) {
      setWallet(null)
      setWalletError("Informe os 11 dígitos do CPF.")
      return
    }
    if (!isValidCPF(clean)) {
      setWallet(null)
      setWalletError("CPF inválido.")
      return
    }
    if (!isOnline) {
      setWallet(null)
      setWalletError("Offline: CPF salvo para creditar benefícios ao reconectar.")
      return
    }
    setLoadingWallet(true)
    setWalletError(null)
    try {
      const res = await getCashbackWallet(clean)
      setWallet(res)
      if (res.customer?.nome) {
        setCustomerName(res.customer.nome)
      }
      setRedeemEnabled(false)
      setRedeemInput("")
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : "Erro ao consultar CPF.")
    } finally {
      setLoadingWallet(false)
    }
  }, [isOnline])

  const handleToggleRedeem = (checked: boolean) => {
    if (!isOnline) {
      toast.warning("Resgate de cashback/pontos indisponível offline.")
      return
    }
    setRedeemEnabled(checked)
    if (checked) {
      setRedeemInput((maxRedeemCents / 100).toFixed(2).replace(".", ","))
    } else {
      setRedeemInput("")
      setOtpPin("")
    }
  }

  const handleRequestOtp = async () => {
    const clean = cpf.replace(/\D/g, "")
    if (clean.length !== 11) return
    setRequestingOtp(true)
    try {
      const res = await requestCashbackPin(clean)
      setOtpSentInfo(`Código enviado para ${res.maskedEmail}`)
      toast.success("Código OTP enviado por e-mail ao cliente.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao enviar OTP.")
    } finally {
      setRequestingOtp(false)
    }
  }

  const handleAddPayment = useCallback(() => {
    if (remainingCents <= 0) return
    const tendered = currentInputCents > 0 ? currentInputCents : remainingCents
    const applied =
      selectedMethod === "cash" ? Math.min(tendered, remainingCents) : Math.min(tendered, remainingCents)

    if (applied <= 0) return
    if (selectedMethod !== "cash" && tendered > remainingCents) {
      toast.warning("Cartão/Pix não aceita valor maior que o restante.")
      return
    }

    const entry: PaymentEntry = {
      id: safeUuid(),
      method: selectedMethod,
      amountCents: applied,
      tenderedCents: selectedMethod === "cash" ? tendered : applied,
    }
    setPayments((prev) => [...prev, entry])
    const nextRem = Math.max(0, remainingCents - applied)
    setAmountInput(nextRem > 0 ? (nextRem / 100).toFixed(2).replace(".", ",") : "")
  }, [remainingCents, currentInputCents, selectedMethod])

  const handleRemovePayment = (id: string) => {
    setPayments((prev) => prev.filter((p) => p.id !== id))
  }

  const handleCompleteSale = useCallback(async () => {
    if (submittingRef.current || submitting) return
    if (!activeShift) {
      toast.error("Abra um turno de caixa antes de concluir a venda.")
      return
    }
    if (!existingOrder && localItems.length === 0) {
      toast.error("Adicione ao menos um item ao pedido.")
      return
    }
    if (overpaidCents > 0) {
      toast.error(
        `Pagamento excede o total líquido em ${formatCentsBRL(overpaidCents)}. Ajuste os lançamentos.`
      )
      return
    }
    if (requiresOtp && otpPin.trim().length < 4) {
      toast.error("Informe o código PIN OTP do cliente para abater o cashback.")
      return
    }

    const cleanCpf = cpf.replace(/\D/g, "")
    const validCpf = cleanCpf.length === 11 && isValidCPF(cleanCpf) ? cleanCpf : null
    const needsLgpdForCpf = Boolean(
      validCpf && (!isOnline || wallet?.status === "not_found")
    )
    const effectiveCpf = needsLgpdForCpf && !lgpdConsent ? null : validCpf
    const effectiveCustomerName = effectiveCpf ? customerName.trim() || null : null
    const effectiveLgpdConsent = effectiveCpf ? lgpdConsent : false

    if (needsLgpdForCpf && !lgpdConsent) {
      toast.info("Sem consentimento LGPD: venda registrada sem vínculo de CPF.")
    }

    // Build final payments list (auto-applies current selected method if operator hit Enter directly)
    let finalPayments: PaymentEntry[] = [...payments]
    let submitPartial = false
    if (remainingCents > 0) {
      if (canSubmitPartial) {
        submitPartial = true
      } else {
        const tendered = currentInputCents > 0 ? currentInputCents : remainingCents
        if (selectedMethod !== "cash" && tendered > remainingCents) {
          toast.warning("Cartão/Pix não aceita valor maior que o restante.")
          return
        }
        const applied = Math.min(tendered, remainingCents)
        if (applied < remainingCents) {
          handleAddPayment()
          toast.info(`Adicionado ${PAYMENT_METHOD_LABEL[selectedMethod]} (${formatCentsBRL(applied)}). Informe o restante.`)
          return
        }
        finalPayments = [
          ...finalPayments,
          {
            id: safeUuid(),
            method: selectedMethod,
            amountCents: applied,
            tenderedCents: selectedMethod === "cash" ? tendered : applied,
          },
        ]
      }
    }

    submittingRef.current = true
    setSubmitting(true)
    const idempotencyKey = idempotencyKeyRef.current || safeUuid()

    try {
      // OFFLINE PATH: NEVER block cash/POS avulso; ALWAYS block cashback redemption
      if (!isOnline) {
        if (existingOrder) {
          toast.error("Fechamento de mesa existente requer conexão. Vendas de balcão funcionam offline.")
          return
        }
        if (!tenantId) {
          toast.error("Estabelecimento não identificado.")
          return
        }
        const totalChange = finalPayments.reduce(
          (sum, p) =>
            p.method === "cash" && p.tenderedCents > p.amountCents
              ? sum + (p.tenderedCents - p.amountCents)
              : sum,
          0
        )
        await enqueuePendingOp({
          opId: idempotencyKey,
          tenantId,
          type: "COUNTER_SALE_COMMIT",
          payload: {
            channel,
            terminalId: activeTerminal?.id ?? null,
            cashShiftId: activeShift.id,
            customerDocument: effectiveCpf,
            customerName: effectiveCustomerName,
            lgpdConsent: effectiveLgpdConsent,
            discountCents,
            items: localItems.map((it) => ({
              productId: it.productId,
              productName: it.productName,
              quantityMillis: it.quantityMillis,
              unitPriceCents: it.unitPriceCents,
              notes: it.notes || null,
              modifiers: it.modifiers,
            })),
            payments: finalPayments.map((p) => ({
              method: p.method,
              amountCents: p.amountCents,
              tenderedCents: p.tenderedCents,
            })),
            totalCents: baseOrderTotalCents,
            createdAtLocal: new Date().toISOString(),
          },
        })
        await refreshPendingOps()

        if (receiptMode === "print") {
          const fakeOrder: PdvOrder = {
            id: idempotencyKey,
            tenantId,
            orderNumber: 0,
            channel,
            tableId: null,
            comandaCode: null,
            guestCount: 1,
            customerLabel: null,
            deliveryInfo: null,
            terminalId: activeTerminal?.id ?? null,
            cashShiftId: activeShift.id,
            customerId: null,
            customerDocumentSnapshot: effectiveCpf,
            customerNameSnapshot: effectiveCustomerName,
            status: "paid",
            deliveryStatus: null,
            subtotalCents: grossSubtotalCents,
            discountCents,
            discountReason: null,
            discountApprovedBy: null,
            serviceFeeBps: 0,
            serviceFeeCents: 0,
            deliveryFeeCents: 0,
            totalCents: baseOrderTotalCents,
            paidCents: baseOrderTotalCents,
            changeCents: totalChange,
            eligibleLoyaltyCents: 0,
            loyaltyPointsTxId: null,
            cashbackLotId: null,
            cashbackRedemptionId: null,
            notes: "OFFLINE",
            openedBy: "local",
            closedBy: "local",
            canceledBy: null,
            cancelReason: null,
            version: 1,
            preBillPrintCount: 0,
            openedAt: new Date().toISOString(),
            closedAt: new Date().toISOString(),
            canceledAt: null,
            updatedAt: new Date().toISOString(),
            items: localItems.map((it) => ({
              id: it.localId,
              tenantId,
              orderId: idempotencyKey,
              productId: it.productId,
              kdsStationId: null,
              productNameSnapshot: it.productName,
              skuSnapshot: null,
              unitSnapshot: "UN",
              unitPriceCents: it.unitPriceCents,
              quantityMillis: it.quantityMillis,
              modifiersTotalCents: it.modifiers.reduce(
                (s, m) => s + m.priceDeltaCents * m.quantity,
                0
              ),
              discountCents: 0,
              lineTotalCents: Math.round(
                ((it.unitPriceCents +
                  it.modifiers.reduce((s, m) => s + m.priceDeltaCents * m.quantity, 0)) *
                  it.quantityMillis) /
                  1000
              ),
              loyaltyEligible: it.loyaltyEligible,
              isAlcoholic: false,
              notes: it.notes || null,
              seatLabel: null,
              kdsStatus: "pending",
              wasProduced: false,
              addedBy: "local",
              canceledBy: null,
              cancelReason: null,
              canceledAt: null,
              modifiers: it.modifiers.map((m, idx) => ({
                id: `${it.localId}-m-${idx}`,
                orderItemId: it.localId,
                modifierOptionId: m.modifierOptionId,
                nameSnapshot: m.nameSnapshot,
                priceDeltaCents: m.priceDeltaCents,
                quantity: m.quantity,
              })),
              createdAt: new Date().toISOString(),
              sentToKdsAt: null,
              readyAt: null,
            })),
            payments: finalPayments.map((p) => ({
              id: p.id,
              orderId: idempotencyKey,
              cashShiftId: activeShift.id,
              method: p.method,
              status: "captured",
              amountCents: p.amountCents,
              tenderedCents: p.tenderedCents,
              changeCents:
                p.method === "cash" ? Math.max(0, p.tenderedCents - p.amountCents) : 0,
              fiscalTreatment: "payment",
              cardBrand: null,
              installments: 1,
              nsu: null,
              authCode: null,
              acquirer: null,
              providerRef: null,
              cashbackRedemptionId: null,
              operatorId: "local",
              paidAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
            })),
          }
          printCustomerReceipt(fakeOrder, tenantName, { offlineQueued: true }).catch(() => {})
        }

        toast.success("Venda salva offline! Será sincronizada automaticamente ao reconectar.")
        onSuccess({
          orderNumber: 0,
          changeCents: totalChange,
          offlineQueued: true,
        })
        onOpenChange(false)
        return
      }

      // ONLINE PATH
      let orderId = existingOrder?.id ?? null

      if (!orderId) {
        const created = await pdvApi.createOrder(
          {
            channel,
            terminalId: activeTerminal?.id ?? null,
            cashShiftId: activeShift.id,
          },
          {
            idempotencyKey: `${idempotencyKey}:order`,
            terminalId: activeTerminal?.id,
            skipAuthRedirect: true,
          }
        )
        orderId = created.id

        for (let i = 0; i < localItems.length; i++) {
          const it = localItems[i]
          await pdvApi.addOrderItem(
            orderId,
            {
              productId: it.productId,
              quantityMillis: it.quantityMillis,
              notes: it.notes || null,
              modifiers: it.modifiers.map((m) => ({
                modifierOptionId: m.modifierOptionId,
                quantity: m.quantity,
              })),
            },
            {
              idempotencyKey: `${idempotencyKey}:item:${i}`,
              terminalId: activeTerminal?.id,
              skipAuthRedirect: true,
            }
          )
        }

        if (discountCents > 0) {
          await pdvApi.applyOrderDiscount(
            orderId,
            {
              discountCents,
              reason: discountReason?.trim() || "Desconto aplicado no caixa",
              ...(discountSupervisorPin
                ? { supervisorPin: discountSupervisorPin }
                : {}),
            },
            { skipAuthRedirect: true }
          )
        }
      }

      const result = await checkoutOrderExact(
        orderId,
        {
          cashShiftId: activeShift.id,
          customerDocument: effectiveCpf,
          customerName: effectiveCustomerName,
          lgpdConsent: effectiveLgpdConsent,
          cashbackRedeemCents: isOnline && !submitPartial ? appliedRedeemCents : 0,
          hybridEarnChoice:
            !submitPartial &&
            wallet?.modules.cashbackEnabled &&
            wallet.modules.loyaltyEnabled &&
            wallet.settings.hybridEarnMode === "choose_at_checkout"
              ? hybridChoice
              : undefined,
          customerPinCode: requiresOtp && !submitPartial ? otpPin.trim() : null,
          firePendingToKds: true,
          ...(submitPartial ? { allowPartial: true } : {}),
          payments: finalPayments.map((p) => ({
            method: p.method,
            amountCents: p.amountCents,
            tenderedCents: p.tenderedCents,
          })),
        },
        idempotencyKey,
        activeTerminal?.id
      )

      if (receiptMode === "print") {
        // Hydrate full items for thermal receipt
        const fullOrder = existingOrder?.items?.length
          ? { ...result.order, items: existingOrder.items, payments: result.payments }
          : await pdvApi.getOrder(result.order.id, { skipAuthRedirect: true }).catch(() => ({
              ...result.order,
              payments: result.payments,
            }))
        printCustomerReceipt(fullOrder, tenantName, {
          loyaltyEarnedPoints: result.loyalty.pointsEarned,
          cashbackEarnedCents: result.loyalty.cashbackEarnedCents,
          cashbackRedeemedCents: result.loyalty.cashbackRedeemedCents,
        }).catch(() => {})
      }

      void refreshShift()

      const isPartialResult = submitPartial || result.order.status === "partially_paid"
      const paidNowCents = finalPayments.reduce((s, p) => s + p.amountCents, 0)
      onSuccess({
        orderNumber: result.order.orderNumber,
        changeCents: result.changeCents,
        isPartial: isPartialResult,
        paidCents: paidNowCents,
        loyaltyEarnedPoints: result.loyalty.pointsEarned,
        cashbackEarnedCents: result.loyalty.cashbackEarnedCents,
        cashbackRedeemedCents: result.loyalty.cashbackRedeemedCents,
      })
      onOpenChange(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao finalizar venda.")
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }, [
    submitting,
    activeShift,
    existingOrder,
    localItems,
    overpaidCents,
    requiresOtp,
    otpPin,
    cpf,
    wallet,
    lgpdConsent,
    payments,
    remainingCents,
    canSubmitPartial,
    currentInputCents,
    selectedMethod,
    handleAddPayment,
    isOnline,
    tenantId,
    channel,
    activeTerminal,
    customerName,
    discountCents,
    discountReason,
    discountSupervisorPin,
    baseOrderTotalCents,
    refreshPendingOps,
    receiptMode,
    grossSubtotalCents,
    tenantName,
    appliedRedeemCents,
    hybridChoice,
    refreshShift,
    onSuccess,
    onOpenChange,
  ])

  // Keyboard shortcuts inside Checkout: 1-6 payment methods, F4 CPF, Enter submit
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F4") {
        e.preventDefault()
        cpfInputRef.current?.focus()
        cpfInputRef.current?.select()
        return
      }
      const inTextInput =
        e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
      if (!inTextInput && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const tile = PAYMENT_TILES.find((t) => t.shortcut === e.key)
        if (tile) {
          e.preventDefault()
          setSelectedMethod(tile.key)
          return
        }
      }
      if (e.key === "Enter" && !inTextInput) {
        e.preventDefault()
        void handleCompleteSale()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, handleCompleteSale])

  const estCashbackEarnCents = useMemo(() => {
    if (isPartialPayment) return 0
    if (!wallet?.modules.cashbackEnabled || !wallet.settings.rateBps) return 0
    if (
      appliedRedeemCents > 0 &&
      wallet.settings.earnOnRedemptionOrder === "none"
    ) {
      return 0
    }
    const base = Math.max(0, eligibleLoyaltyCents - appliedRedeemCents)
    return Math.floor((base * wallet.settings.rateBps) / 10000)
  }, [isPartialPayment, wallet, appliedRedeemCents, eligibleLoyaltyCents])

  const estPointsEarn = useMemo(() => {
    if (isPartialPayment) return 0
    if (!wallet?.modules.loyaltyEnabled || !wallet.modules.pointsConversionReal) return 0
    const base = Math.max(0, eligibleLoyaltyCents - appliedRedeemCents)
    return Math.floor(base / 100 / wallet.modules.pointsConversionReal)
  }, [isPartialPayment, wallet, eligibleLoyaltyCents, appliedRedeemCents])

  const showHybridChooser =
    wallet?.modules.cashbackEnabled &&
    wallet.modules.loyaltyEnabled &&
    wallet.settings.hybridEarnMode === "choose_at_checkout"

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[94dvh] w-[calc(100%-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="border-b px-5 py-3.5">
          <DialogTitle className="flex items-center justify-between font-heading text-lg font-bold">
            <span>
              FINALIZAR VENDA{" "}
              <span className="text-muted-foreground">
                • {existingOrder ? `Pedido #${existingOrder.orderNumber}` : "Balcão"}
              </span>
            </span>
          </DialogTitle>
        </DialogHeader>

        <div className="grid flex-1 grid-cols-1 divide-y overflow-y-auto md:grid-cols-2 md:divide-x md:divide-y-0">
          {/* LEFT: Customer & Pontus Loyalty / Cashback */}
          <div className="flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-sm font-bold uppercase tracking-wide text-muted-foreground">
                1. Cliente & Benefícios Pontus
              </h3>
              <kbd className="hidden rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline">
                F4
              </kbd>
            </div>

            <div className="flex gap-2">
              <Input
                ref={cpfInputRef}
                value={cpf}
                inputMode="numeric"
                placeholder="000.000.000-00"
                aria-label="CPF do cliente (opcional)"
                onChange={(e) => {
                  const formatted = formatCPF(e.target.value)
                  setCpf(formatted)
                  if (formatted.replace(/\D/g, "").length === 11 && isOnline) {
                    void handleLookupCpf(formatted)
                  }
                }}
                className="h-12 min-w-0 flex-1 px-3 text-sm tabular-nums"
              />
              <Button
                type="button"
                variant="outline"
                disabled={loadingWallet}
                onClick={() => void handleLookupCpf(cpf)}
                className="h-12 shrink-0 px-4"
              >
                {loadingWallet ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
              </Button>
              {cpf && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setCpf("")
                    setWallet(null)
                    setWalletError(null)
                    setRedeemEnabled(false)
                    setRedeemInput("")
                    setCustomerName("")
                  }}
                  className="h-12 shrink-0 px-3"
                  aria-label="Limpar CPF"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>

            {walletError && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">
                {walletError}
              </p>
            )}

            {/* Offline Warning for Cashback Redemption */}
            {!isOnline && (
              <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Resgate de cashback e pontos <strong>pausado offline</strong>. Se informar CPF,
                  ele será salvo para creditar benefícios automaticamente ao reconectar.
                </span>
              </div>
            )}

            {/* Identified Customer Card */}
            {wallet && wallet.status !== "not_found" && (
              <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-heading text-base font-bold text-foreground">
                      {wallet.customer?.nome || "Cliente Identificado"}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      CPF: {formatCPF(wallet.customer?.document || cpf)}
                    </p>
                  </div>
                  <Sparkles className="h-5 w-5 text-accent" />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {wallet.modules.cashbackEnabled && (
                    <div className="rounded-lg border bg-card p-2.5">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        Cashback disponível
                      </p>
                      <p className="font-heading text-base font-bold tabular-nums text-[#C25614] dark:text-accent">
                        {formatCentsBRL(wallet.availableCents)}
                      </p>
                    </div>
                  )}
                  {wallet.modules.loyaltyEnabled && (
                    <div className="rounded-lg border bg-card p-2.5">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        Saldo {wallet.modules.pointName || "Pontos"}
                      </p>
                      <p className="font-heading text-base font-bold tabular-nums text-primary">
                        {wallet.pointsAvailable.toLocaleString("pt-BR")} pts
                      </p>
                    </div>
                  )}
                </div>

                {/* 1-tap Cashback Redemption Toggle */}
                {wallet.modules.cashbackEnabled && (
                  <div className="space-y-2 rounded-xl border bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-foreground">
                          Abater Cashback
                        </p>
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                          Máx. neste pedido: {formatCentsBRL(maxRedeemCents)}
                        </p>
                      </div>
                      <Switch
                        checked={redeemEnabled}
                        disabled={!isOnline || maxRedeemCents <= 0}
                        onCheckedChange={handleToggleRedeem}
                        aria-label="Abater Cashback"
                      />
                    </div>

                    {redeemEnabled && (
                      <div className="space-y-2 pt-1">
                        <Input
                          inputMode="decimal"
                          value={redeemInput}
                          onChange={(e) => setRedeemInput(e.target.value)}
                          placeholder="0,00"
                          className="h-11 font-bold tabular-nums text-[#C25614] dark:text-accent"
                        />
                        {requiresOtp && (
                          <div className="space-y-2 rounded-lg border border-accent/30 bg-accent/10 p-2.5">
                            <p className="text-xs font-semibold text-[#C25614] dark:text-accent">
                              Resgate acima de{" "}
                              {formatCentsBRL(wallet.settings.requirePinAboveCents)} exige PIN OTP
                            </p>
                            <div className="flex gap-2">
                              <Input
                                value={otpPin}
                                inputMode="numeric"
                                maxLength={6}
                                onChange={(e) =>
                                  setOtpPin(e.target.value.replace(/\D/g, ""))
                                }
                                placeholder="PIN 6 dígitos"
                                className="h-10 bg-background tracking-widest tabular-nums"
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={requestingOtp || !wallet.hasVerifiedEmail}
                                onClick={() => void handleRequestOtp()}
                                className="h-10 shrink-0"
                              >
                                {requestingOtp ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  "Enviar OTP"
                                )}
                              </Button>
                            </div>
                            {otpSentInfo && (
                              <p className="text-[11px] text-muted-foreground">{otpSentInfo}</p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Hybrid choose_at_checkout selector */}
                {showHybridChooser && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setHybridChoice("cashback")}
                      className={`flex h-11 items-center justify-center gap-1.5 rounded-lg border text-xs font-bold ${
                        hybridChoice === "cashback"
                          ? "border-accent bg-accent text-white"
                          : "bg-card text-foreground"
                      }`}
                    >
                      <Gift className="h-4 w-4" />
                      Gerar Cashback
                    </button>
                    <button
                      type="button"
                      onClick={() => setHybridChoice("points")}
                      className={`flex h-11 items-center justify-center gap-1.5 rounded-lg border text-xs font-bold ${
                        hybridChoice === "points"
                          ? "border-primary bg-primary text-primary-foreground"
                          : "bg-card text-foreground"
                      }`}
                    >
                      <Sparkles className="h-4 w-4" />
                      Gerar Pontos
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* New CPF or Offline CPF Inline LGPD */}
            {showInlineLgpd && (
              <div className="space-y-3 rounded-xl border border-accent/30 bg-accent/5 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-[#C25614] dark:text-accent">
                  {wallet?.status === "not_found"
                    ? "Novo cliente Pontus — cadastro rápido"
                    : "Consentimento LGPD (modo offline)"}
                </p>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nome (opcional)"
                  aria-label="Nome do cliente (opcional)"
                  className="h-11 bg-background text-sm"
                />
                <label className="flex cursor-pointer items-start gap-2.5 text-xs text-foreground">
                  <Checkbox
                    checked={lgpdConsent}
                    onCheckedChange={(v) => setLgpdConsent(Boolean(v))}
                    className="mt-0.5"
                  />
                  <span>
                    Cliente autoriza cadastro no programa de fidelidade (LGPD Art. 8º).{" "}
                    {!lgpdConsent && (
                      <span className="text-muted-foreground">
                        (Se desmarcado, a venda será concluída sem vincular o CPF.)
                      </span>
                    )}
                  </span>
                </label>
              </div>
            )}

            {/* Order Totals Summary */}
            <div className="mt-auto space-y-1.5 rounded-xl border bg-muted/40 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-semibold tabular-nums">
                  {formatCentsBRL(grossSubtotalCents)}
                </span>
              </div>
              {effectiveDiscountCents > 0 && (
                <div className="flex justify-between text-destructive">
                  <span>Desconto</span>
                  <span className="font-semibold tabular-nums">
                    -{formatCentsBRL(effectiveDiscountCents)}
                  </span>
                </div>
              )}
              {serviceFeeCents > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Taxa de serviço</span>
                  <span className="font-semibold tabular-nums">
                    {formatCentsBRL(serviceFeeCents)}
                  </span>
                </div>
              )}
              {appliedRedeemCents > 0 && (
                <div className="flex justify-between font-semibold text-[#C25614] dark:text-accent">
                  <span>(-) Cashback Pontus</span>
                  <span className="tabular-nums">-{formatCentsBRL(appliedRedeemCents)}</span>
                </div>
              )}
              {alreadyPaidCents > 0 && (
                <div className="flex justify-between text-success">
                  <span>Já pago anteriormente</span>
                  <span className="font-semibold tabular-nums">
                    -{formatCentsBRL(alreadyPaidCents)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t pt-2 font-heading text-xl font-bold">
                <span>LÍQUIDO</span>
                <span className="tabular-nums text-primary">
                  {formatCentsBRL(netDueCents)}
                </span>
              </div>
              {(estCashbackEarnCents > 0 || estPointsEarn > 0) && (
                <p className="text-xs font-semibold text-[#C25614] dark:text-accent tabular-nums">
                  Ganho estimado nesta venda:
                  {estCashbackEarnCents > 0 ? ` +${formatCentsBRL(estCashbackEarnCents)} CB` : ""}
                  {estCashbackEarnCents > 0 && estPointsEarn > 0 ? " |" : ""}
                  {estPointsEarn > 0 ? ` +${estPointsEarn} pts` : ""}
                </p>
              )}
            </div>
          </div>

          {/* RIGHT: Payment Methods & Finish */}
          <div className="flex flex-col gap-4 p-5">
            <h3 className="font-heading text-sm font-bold uppercase tracking-wide text-muted-foreground">
              2. Formas de Pagamento
            </h3>

            {/* 6 Big Payment Method Tiles */}
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_TILES.map((tile) => {
                const Icon = tile.icon
                const active = selectedMethod === tile.key
                return (
                  <button
                    key={tile.key}
                    type="button"
                    onClick={() => {
                      setSelectedMethod(tile.key)
                      if (remainingCents > 0) {
                        setAmountInput((remainingCents / 100).toFixed(2).replace(".", ","))
                      }
                    }}
                    className={`relative flex h-16 flex-col items-center justify-center gap-1 rounded-xl border text-xs font-bold transition-all ${
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-sm"
                        : "bg-card text-foreground hover:bg-muted"
                    }`}
                  >
                    <kbd
                      className={`absolute top-1 left-1.5 font-mono text-[9px] ${
                        active ? "text-white/75" : "text-muted-foreground"
                      }`}
                    >
                      {tile.shortcut}
                    </kbd>
                    <Icon className="h-5 w-5" />
                    <span>{tile.label}</span>
                  </button>
                )
              })}
            </div>

            {/* Amount Input + Smart Cash Bills */}
            <div className="space-y-2">
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1">
                  <Label htmlFor="checkout-amount">
                    {selectedMethod === "cash" ? "VALOR RECEBIDO (R$)" : "VALOR (R$)"}
                  </Label>
                  <Input
                    id="checkout-amount"
                    inputMode="decimal"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder={(remainingCents / 100).toFixed(2).replace(".", ",")}
                    className="h-14 font-heading text-2xl font-bold tabular-nums"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={remainingCents <= 0}
                  onClick={handleAddPayment}
                  className="h-14 px-4 font-bold"
                >
                  + Split
                </Button>
              </div>

              {selectedMethod === "cash" && smartBills.length > 0 && (
                <div className="grid grid-cols-4 gap-1.5">
                  {smartBills.map((cents, idx) => (
                    <button
                      key={cents}
                      type="button"
                      onClick={() =>
                        setAmountInput((cents / 100).toFixed(2).replace(".", ","))
                      }
                      className={`h-11 rounded-xl border text-xs font-bold tabular-nums transition-colors ${
                        currentInputCents === cents
                          ? "border-primary bg-primary/15 text-primary"
                          : "bg-card hover:bg-muted"
                      }`}
                    >
                      {idx === 0 ? `Exato` : formatCentsBRL(cents)}
                    </button>
                  ))}
                </div>
              )}

              {isSuspiciousChange && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Troco muito alto! Verifique se você digitou o valor sem vírgula.
                </div>
              )}
            </div>

            {/* Split Payments List */}
            {payments.length > 0 && (
              <div className="max-h-28 space-y-1.5 overflow-y-auto rounded-xl border bg-muted/20 p-2">
                {payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg bg-card px-3 py-2 text-xs"
                  >
                    <span className="font-semibold">
                      {PAYMENT_METHOD_LABEL[p.method] ?? p.method}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold tabular-nums">
                        {formatCentsBRL(p.tenderedCents > p.amountCents ? p.tenderedCents : p.amountCents)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemovePayment(p.id)}
                        aria-label="Remover pagamento"
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Live Restante & Huge Troco */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border bg-muted/40 p-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Restante
                </p>
                <p className="font-heading text-xl font-bold whitespace-nowrap tabular-nums text-foreground sm:text-2xl">
                  {formatCentsBRL(remainingCents)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Troco
                </p>
                <p className="font-heading text-xl font-bold whitespace-nowrap tabular-nums text-success sm:text-2xl">
                  {formatCentsBRL(totalChangeDisplay)}
                </p>
              </div>
            </div>

            {/* Receipt Radio */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setReceiptMode("print")}
                className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-colors ${
                  receiptMode === "print"
                    ? "border-primary bg-primary/10 text-primary"
                    : "bg-card text-muted-foreground"
                }`}
              >
                <Printer className="h-4 w-4" />
                Imprimir 80mm
              </button>
              <button
                type="button"
                onClick={() => setReceiptMode("none")}
                className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-colors ${
                  receiptMode === "none"
                    ? "border-primary bg-primary/10 text-primary"
                    : "bg-card text-muted-foreground"
                }`}
              >
                Sem recibo
              </button>
            </div>

            {overpaidCents > 0 && (
              <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs font-semibold text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Pagamento excede o total líquido em{" "}
                  <strong className="tabular-nums">{formatCentsBRL(overpaidCents)}</strong>. Remova
                  ou ajuste os lançamentos antes de concluir.
                </span>
              </div>
            )}

            {canSubmitPartial && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  <strong>Pagamento parcial:</strong> será registrado{" "}
                  <span className="tabular-nums">{formatCentsBRL(paidByEntriesCents)}</span> e
                  restará{" "}
                  <span className="tabular-nums">{formatCentsBRL(remainingCents)}</span> em aberto.
                  Resgate e acúmulo de cashback ficam desabilitados neste lançamento.
                </span>
              </div>
            )}

            {/* Giant CTA */}
            <Button
              type="button"
              disabled={submitting || !activeShift || overpaidCents > 0}
              onClick={() => void handleCompleteSale()}
              className="mt-auto h-16 w-full gap-1.5 overflow-hidden bg-accent px-4 text-sm font-bold text-white hover:bg-accent/90 sm:text-base"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin" />
                  Finalizando...
                </>
              ) : canSubmitPartial ? (
                <>
                  <Check className="h-5 w-5 shrink-0" />
                  <span className="truncate tabular-nums">
                    PARCIAL {formatCentsBRL(paidByEntriesCents)}
                  </span>
                </>
              ) : (
                <>
                  <Check className="h-5 w-5 shrink-0" />
                  <span className="whitespace-nowrap">CONCLUIR VENDA</span>
                  <kbd className="ml-1 hidden shrink-0 rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px] xl:inline-flex">
                    ENTER
                  </kbd>
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
