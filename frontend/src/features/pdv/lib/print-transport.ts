import { formatCentsBRL } from "../pdv.types"
import type {
  PdvCashShiftSummary,
  PdvDiningTable,
  PdvOrder,
  PdvOrderItem,
} from "../pdv.types"

export interface PrintTransport {
  readonly name: "browser_print" | "pontus_bridge"
  isAvailable: () => Promise<boolean>
  printHtml: (title: string, bodyHtml: string) => Promise<void>
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: "Dinheiro",
  pix_static: "Pix",
  pix_dynamic: "Pix QR",
  credit_card: "Crédito",
  debit_card: "Débito",
  voucher_meal: "VR/VA",
  cashback: "Cashback Pontus",
  store_credit: "Crédito Loja",
  other: "Outros",
}

function escapeHtml(value: string | null | undefined): string {
  if (!value) return ""
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function formatQty(millis: number): string {
  const qty = millis / 1000
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(3).replace(".", ",")
}

function formatDateTime(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date()
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

function buildThermalDocument(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: 80mm auto;
      margin: 3mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: "Courier New", Courier, monospace;
      font-size: 11px;
      line-height: 1.35;
      color: #000;
      width: 74mm;
      margin: 0 auto;
      padding: 4px 0 14px;
    }
    .center { text-align: center; }
    .right { text-align: right; }
    .bold { font-weight: 700; }
    .lg { font-size: 14px; }
    .xl { font-size: 16px; }
    .muted { font-size: 10px; color: #222; }
    .sep {
      border-top: 1px dashed #000;
      margin: 6px 0;
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 6px;
    }
    .item {
      margin-bottom: 4px;
    }
    .mod {
      padding-left: 10px;
      font-size: 10px;
    }
    .note {
      padding-left: 10px;
      font-weight: 700;
      text-transform: uppercase;
      font-size: 10px;
    }
    .disclaimer {
      margin-top: 8px;
      padding: 4px;
      border: 1px solid #000;
      text-align: center;
      font-weight: 700;
      font-size: 10px;
    }
    @media print {
      body { width: auto; }
    }
  </style>
</head>
<body>
  ${bodyHtml}
</body>
</html>`
}

export const browserPrintTransport: PrintTransport = {
  name: "browser_print",
  isAvailable: async () => typeof window !== "undefined" && typeof window.print === "function",
  printHtml: async (title, bodyHtml) => {
    if (typeof window === "undefined" || typeof document === "undefined") return
    return new Promise<void>((resolve, reject) => {
      const iframe = document.createElement("iframe")
      iframe.setAttribute("aria-hidden", "true")
      iframe.style.cssText =
        "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;"

      let printed = false
      let cleaned = false
      let loadFallbackTimer: number | null = null
      let cleanupTimer: number | null = null

      const cleanup = () => {
        if (cleaned) return
        cleaned = true
        if (loadFallbackTimer !== null) window.clearTimeout(loadFallbackTimer)
        if (cleanupTimer !== null) window.clearTimeout(cleanupTimer)
        iframe.onload = null
        try {
          iframe.contentWindow?.removeEventListener("afterprint", cleanup)
        } catch {
          // Ignora erro caso o frame já tenha sido removido
        }
        iframe.remove()
      }

      const triggerPrint = () => {
        if (printed || cleaned) return
        printed = true
        if (loadFallbackTimer !== null) {
          window.clearTimeout(loadFallbackTimer)
          loadFallbackTimer = null
        }
        const win = iframe.contentWindow
        if (!win) {
          cleanup()
          reject(new Error("Não foi possível inicializar a janela de impressão."))
          return
        }
        try {
          win.addEventListener("afterprint", cleanup, { once: true })
          win.focus()
          win.print()
          cleanupTimer = window.setTimeout(cleanup, 60_000)
          resolve()
        } catch (err) {
          cleanup()
          reject(
            err instanceof Error
              ? err
              : new Error("Falha ao disparar impressão no navegador.")
          )
        }
      }

      iframe.onload = triggerPrint
      document.body.appendChild(iframe)

      const html = buildThermalDocument(title, bodyHtml)
      if (typeof iframe.srcdoc === "string") {
        iframe.srcdoc = html
      } else {
        const doc = (iframe as HTMLIFrameElement).contentDocument
        if (!doc) {
          cleanup()
          reject(new Error("Não foi possível preparar o documento para impressão."))
          return
        }
        doc.open()
        doc.write(html)
        doc.close()
      }

      loadFallbackTimer = window.setTimeout(triggerPrint, 500)
    })
  },
}

const PONTUS_BRIDGE_HEALTH_URL = "http://127.0.0.1:9191/health"
const BRIDGE_CACHE_TTL_MS = 15_000
let bridgeProbeCache: { value: boolean; expiresAt: number } | null = null

export async function probePontusBridge(): Promise<boolean> {
  if (typeof window === "undefined") return false
  const now = Date.now()
  if (bridgeProbeCache && bridgeProbeCache.expiresAt > now) {
    return bridgeProbeCache.value
  }
  try {
    const res = await fetch(PONTUS_BRIDGE_HEALTH_URL, {
      method: "GET",
      signal: AbortSignal.timeout(700),
    })
    bridgeProbeCache = { value: res.ok, expiresAt: now + BRIDGE_CACHE_TTL_MS }
    return res.ok
  } catch {
    bridgeProbeCache = { value: false, expiresAt: now + BRIDGE_CACHE_TTL_MS }
    return false
  }
}

export const pontusBridgeTransport: PrintTransport = {
  name: "pontus_bridge",
  isAvailable: probePontusBridge,
  printHtml: async (title, bodyHtml) => {
    const online = await probePontusBridge()
    if (!online) {
      return browserPrintTransport.printHtml(title, bodyHtml)
    }
    try {
      const res = await fetch("http://127.0.0.1:9191/print", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, html: buildThermalDocument(title, bodyHtml), widthMm: 80 }),
        signal: AbortSignal.timeout(2500),
      })
      if (!res.ok) {
        return browserPrintTransport.printHtml(title, bodyHtml)
      }
    } catch {
      return browserPrintTransport.printHtml(title, bodyHtml)
    }
  },
}

async function dispatchPrint(title: string, bodyHtml: string): Promise<void> {
  const bridgeReady = await probePontusBridge()
  if (bridgeReady) {
    return pontusBridgeTransport.printHtml(title, bodyHtml)
  }
  return browserPrintTransport.printHtml(title, bodyHtml)
}

function renderOrderItemsHtml(items: PdvOrderItem[] | undefined): string {
  const activeItems = (items ?? []).filter((it) => !it.canceledAt)
  if (activeItems.length === 0) {
    return `<div class="muted center">Sem itens listados</div>`
  }
  return activeItems
    .map((item) => {
      const modsHtml = (item.modifiers ?? [])
        .map(
          (m) =>
            `<div class="mod">+ ${m.quantity > 1 ? `${m.quantity}x ` : ""}${escapeHtml(m.nameSnapshot)}${
              m.priceDeltaCents > 0 ? ` (${formatCentsBRL(m.priceDeltaCents * m.quantity)})` : ""
            }</div>`
        )
        .join("")
      const notesHtml = item.notes
        ? `<div class="note">&raquo; ${escapeHtml(item.notes)}</div>`
        : ""
      return `
        <div class="item">
          <div class="row">
            <span class="bold">${formatQty(item.quantityMillis)}x ${escapeHtml(item.productNameSnapshot)}</span>
            <span class="bold">${formatCentsBRL(item.lineTotalCents)}</span>
          </div>
          ${modsHtml}
          ${notesHtml}
        </div>`
    })
    .join("")
}

export async function printCustomerReceipt(
  order: PdvOrder,
  tenantName?: string,
  extra?: {
    loyaltyEarnedPoints?: number
    cashbackEarnedCents?: number
    cashbackRedeemedCents?: number
    offlineQueued?: boolean
  }
): Promise<void> {
  const paymentsHtml = (order.payments ?? [])
    .filter((p) => p.status !== "voided" && p.status !== "failed")
    .map(
      (p) =>
        `<div class="row"><span>${escapeHtml(PAYMENT_METHOD_LABELS[p.method] ?? p.method)}</span><span>${formatCentsBRL(
          p.tenderedCents > p.amountCents && p.method === "cash" ? p.tenderedCents : p.amountCents
        )}</span></div>`
    )
    .join("")

  const loyaltyRows: string[] = []
  if (extra?.cashbackRedeemedCents && extra.cashbackRedeemedCents > 0) {
    loyaltyRows.push(
      `<div class="row"><span>Cashback Pontus</span><span>-${formatCentsBRL(extra.cashbackRedeemedCents)}</span></div>`
    )
  }
  if (extra?.cashbackEarnedCents && extra.cashbackEarnedCents > 0) {
    loyaltyRows.push(
      `<div class="row bold"><span>Cashback ganho</span><span>+${formatCentsBRL(extra.cashbackEarnedCents)}</span></div>`
    )
  }
  if (extra?.loyaltyEarnedPoints && extra.loyaltyEarnedPoints > 0) {
    loyaltyRows.push(
      `<div class="row bold"><span>Pontos ganhos</span><span>+${extra.loyaltyEarnedPoints} pts</span></div>`
    )
  }

  const html = `
    <div class="center">
      <div class="bold lg">${escapeHtml(tenantName || "PONTUS PDV")}</div>
      <div class="muted">${formatDateTime(order.closedAt ?? order.openedAt)}</div>
      <div class="bold" style="margin-top:4px;">PEDIDO #${order.orderNumber > 0 ? order.orderNumber : "OFF"}</div>
      ${order.customerNameSnapshot ? `<div class="muted">Cliente: ${escapeHtml(order.customerNameSnapshot)}</div>` : ""}
      ${order.customerDocumentSnapshot ? `<div class="muted">CPF: ${escapeHtml(order.customerDocumentSnapshot)}</div>` : ""}
      ${extra?.offlineQueued ? `<div class="bold muted">*** REGISTRADO EM CONTINGÊNCIA OFFLINE ***</div>` : ""}
    </div>
    <div class="sep"></div>
    ${renderOrderItemsHtml(order.items)}
    <div class="sep"></div>
    <div class="row"><span>Subtotal</span><span>${formatCentsBRL(order.subtotalCents)}</span></div>
    ${order.discountCents > 0 ? `<div class="row"><span>Desconto</span><span>-${formatCentsBRL(order.discountCents)}</span></div>` : ""}
    ${order.serviceFeeCents > 0 ? `<div class="row"><span>Taxa de Serviço</span><span>${formatCentsBRL(order.serviceFeeCents)}</span></div>` : ""}
    ${order.deliveryFeeCents > 0 ? `<div class="row"><span>Taxa de Entrega</span><span>${formatCentsBRL(order.deliveryFeeCents)}</span></div>` : ""}
    <div class="row bold lg" style="margin-top:4px;"><span>TOTAL</span><span>${formatCentsBRL(order.totalCents)}</span></div>
    ${paymentsHtml ? `<div class="sep"></div>${paymentsHtml}` : ""}
    ${order.changeCents > 0 ? `<div class="row bold"><span>TROCO</span><span>${formatCentsBRL(order.changeCents)}</span></div>` : ""}
    ${loyaltyRows.length > 0 ? `<div class="sep"></div>${loyaltyRows.join("")}` : ""}
    <div class="disclaimer">DOCUMENTO NÃO FISCAL</div>
    <div class="center muted" style="margin-top:6px;">Obrigado pela preferência! • Pontus</div>
  `

  return dispatchPrint(`Recibo #${order.orderNumber}`, html)
}

export async function printPreBill(
  table: Pick<PdvDiningTable, "code" | "label">,
  order: PdvOrder,
  tenantName?: string
): Promise<void> {
  const guests = Math.max(1, order.guestCount || 1)
  const html = `
    <div class="center">
      <div class="bold lg">${escapeHtml(tenantName || "PONTUS PDV")}</div>
      <div class="bold">PRÉ-CONTA — CONFERÊNCIA</div>
      <div class="bold xl">${escapeHtml(table.label || table.code)}</div>
      <div class="muted">Pedido #${order.orderNumber} • ${formatDateTime()}</div>
    </div>
    <div class="sep"></div>
    ${renderOrderItemsHtml(order.items)}
    <div class="sep"></div>
    <div class="row"><span>Subtotal</span><span>${formatCentsBRL(order.subtotalCents)}</span></div>
    ${order.discountCents > 0 ? `<div class="row"><span>Desconto</span><span>-${formatCentsBRL(order.discountCents)}</span></div>` : ""}
    ${order.serviceFeeCents > 0 ? `<div class="row"><span>Taxa de Serviço (${(order.serviceFeeBps / 100).toFixed(0)}%)</span><span>${formatCentsBRL(order.serviceFeeCents)}</span></div>` : ""}
    <div class="row bold lg" style="margin-top:4px;"><span>TOTAL</span><span>${formatCentsBRL(order.totalCents)}</span></div>
    ${guests > 1 ? `<div class="row muted"><span>Sugestão p/ ${guests} pessoas</span><span>${formatCentsBRL(Math.ceil(order.totalCents / guests))}/pessoa</span></div>` : ""}
    ${order.paidCents > 0 ? `<div class="row"><span>Já pago</span><span>-${formatCentsBRL(order.paidCents)}</span></div><div class="row bold"><span>RESTANTE</span><span>${formatCentsBRL(Math.max(0, order.totalCents - order.paidCents))}</span></div>` : ""}
    <div class="disclaimer">DOCUMENTO NÃO FISCAL • CONFERÊNCIA</div>
  `
  return dispatchPrint(`Pré-conta ${table.code}`, html)
}

export async function printKitchenTicket(
  order: Pick<PdvOrder, "orderNumber" | "channel" | "customerLabel" | "notes">,
  items: PdvOrderItem[],
  label?: string
): Promise<void> {
  const itemsHtml = items
    .map((item) => {
      const modsHtml = (item.modifiers ?? [])
        .map((m) => `<div class="note">&raquo; ${escapeHtml(m.nameSnapshot)}</div>`)
        .join("")
      const noteHtml = item.notes
        ? `<div class="note">&raquo; ${escapeHtml(item.notes)}</div>`
        : ""
      return `
        <div class="item" style="margin-bottom:8px;">
          <div class="bold lg">${formatQty(item.quantityMillis)}x ${escapeHtml(item.productNameSnapshot)}</div>
          ${modsHtml}
          ${noteHtml}
        </div>`
    })
    .join("")

  const html = `
    <div class="center">
      <div class="bold xl">COZINHA #${order.orderNumber}</div>
      <div class="bold lg">${escapeHtml(label || order.customerLabel || order.channel.toUpperCase())}</div>
      <div class="muted">${formatDateTime()}</div>
    </div>
    <div class="sep"></div>
    ${itemsHtml}
    ${order.notes ? `<div class="sep"></div><div class="note">&raquo; OBS: ${escapeHtml(order.notes)}</div>` : ""}
    <div class="disclaimer">TICKET DE PRODUÇÃO — DOCUMENTO NÃO FISCAL</div>
  `
  return dispatchPrint(`Cozinha #${order.orderNumber}`, html)
}

export async function printShiftClosing(
  summary: PdvCashShiftSummary,
  tenantName?: string
): Promise<void> {
  const methodsHtml = Object.entries(summary.totalsByMethod ?? {})
    .map(
      ([method, amount]) =>
        `<div class="row"><span>${escapeHtml(PAYMENT_METHOD_LABELS[method] ?? method)}</span><span>${formatCentsBRL(amount)}</span></div>`
    )
    .join("")

  const variance = summary.shift.varianceCents ?? 0
  const varianceLabel =
    variance === 0 ? "EXATO" : variance < 0 ? "QUEBRA" : "SOBRA"

  const ordersCount = summary.ordersCount ?? 0
  const canceledOrdersCount = summary.canceledOrdersCount ?? 0
  const totalSalesCents = summary.totalSalesCents ?? 0
  const totalDiscountsCents = summary.totalDiscountsCents ?? 0
  const totalCashbackRedeemedCents =
    summary.totalCashbackRedeemedCents ??
    (summary as { cashbackCents?: number }).cashbackCents ??
    0

  const html = `
    <div class="center">
      <div class="bold lg">${escapeHtml(tenantName || "PONTUS PDV")}</div>
      <div class="bold">FECHAMENTO DE CAIXA</div>
      <div class="muted">Aberto: ${formatDateTime(summary.shift.openedAt)}</div>
      <div class="muted">Fechado: ${formatDateTime(summary.shift.closedAt)}</div>
    </div>
    <div class="sep"></div>
    <div class="row"><span>Pedidos pagos</span><span class="bold">${ordersCount}</span></div>
    <div class="row"><span>Pedidos cancelados</span><span>${canceledOrdersCount}</span></div>
    <div class="row"><span>Total de vendas</span><span class="bold">${formatCentsBRL(totalSalesCents)}</span></div>
    <div class="row"><span>Descontos</span><span>-${formatCentsBRL(totalDiscountsCents)}</span></div>
    <div class="row"><span>Cashback utilizado</span><span>${formatCentsBRL(totalCashbackRedeemedCents)}</span></div>
    <div class="sep"></div>
    <div class="bold" style="margin-bottom:4px;">POR FORMA DE PAGAMENTO</div>
    ${methodsHtml || `<div class="muted">Sem recebimentos</div>`}
    <div class="sep"></div>
    <div class="row"><span>Fundo inicial</span><span>${formatCentsBRL(summary.shift.openingFloatCents)}</span></div>
    <div class="row"><span>Esperado em gaveta</span><span class="bold">${formatCentsBRL(summary.shift.expectedCashCents)}</span></div>
    <div class="row"><span>Contado / Informado</span><span class="bold">${formatCentsBRL(summary.shift.countedCashCents ?? 0)}</span></div>
    <div class="row bold lg" style="margin-top:4px;"><span>DIFERENÇA (${varianceLabel})</span><span>${formatCentsBRL(variance)}</span></div>
    ${summary.shift.notes ? `<div class="sep"></div><div class="muted">Obs: ${escapeHtml(summary.shift.notes)}</div>` : ""}
    <div class="disclaimer">DOCUMENTO NÃO FISCAL • CONFERÊNCIA DE TURNO</div>
  `
  return dispatchPrint(`Fechamento Caixa`, html)
}
