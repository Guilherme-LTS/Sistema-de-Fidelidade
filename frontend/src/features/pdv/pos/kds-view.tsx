"use client"

import { useEffect, useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Check, ChefHat, Clock, Loader2, Play, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { pdvApi } from "../pdv.api"
import type { PdvKdsStatus } from "../pdv.types"
import { usePdv } from "./pdv-context"
import {
  CHANNEL_LABEL,
  formatMmSs,
  formatQty,
  listKdsTicketsLive,
  type PdvKdsTicketLive,
} from "./pdv-order-actions"

export function KdsView() {
  const queryClient = useQueryClient()
  const { tenantId, isOnline } = usePdv()

  const [stationFilter, setStationFilter] = useState<string>("all")
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null)
  const [recalling, setRecalling] = useState(false)

  // Live 1s timer tick for mm:ss SLA counters
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const stationsQuery = useQuery({
    queryKey: ["pdv", "kds", "stations", tenantId],
    queryFn: () => pdvApi.listKdsStations({ skipAuthRedirect: true }),
    enabled: Boolean(tenantId) && isOnline,
    staleTime: 60_000,
  })

  const ticketsQuery = useQuery({
    queryKey: ["pdv", "kds", tenantId, "board", stationFilter],
    queryFn: () =>
      listKdsTicketsLive({
        stationId: stationFilter === "all" ? undefined : stationFilter,
        status: "queued,in_progress,ready",
      }),
    enabled: Boolean(tenantId) && isOnline,
    refetchInterval: isOnline ? 15_000 : false,
  })

  const stations = useMemo(
    () => (stationsQuery.data ?? []).filter((s) => s.isActive),
    [stationsQuery.data]
  )
  const tickets = useMemo(() => ticketsQuery.data ?? [], [ticketsQuery.data])

  const counts = useMemo(() => {
    let queued = 0
    let inProgress = 0
    let ready = 0
    for (const t of tickets) {
      if (t.status === "queued") queued += 1
      else if (t.status === "in_progress") inProgress += 1
      else if (t.status === "ready") ready += 1
    }
    return { queued, inProgress, ready }
  }, [tickets])

  const handleAdvanceStatus = async (ticket: PdvKdsTicketLive) => {
    const nextStatus: PdvKdsStatus =
      ticket.status === "queued"
        ? "in_progress"
        : ticket.status === "in_progress"
          ? "ready"
          : "bumped"

    setBusyTicketId(ticket.id)
    try {
      await pdvApi.updateKdsTicketStatus(ticket.id, nextStatus, {
        skipAuthRedirect: true,
      })
      await queryClient.invalidateQueries({ queryKey: ["pdv", "kds"] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar ticket.")
    } finally {
      setBusyTicketId(null)
    }
  }

  const handleRecall = async () => {
    setRecalling(true)
    try {
      await pdvApi.recallKdsTicket(
        { stationId: stationFilter === "all" ? undefined : stationFilter },
        { skipAuthRedirect: true }
      )
      await queryClient.invalidateQueries({ queryKey: ["pdv", "kds"] })
      toast.success("Último pedido reaberto na fila!")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nenhum pedido para reabrir.")
    } finally {
      setRecalling(false)
    }
  }

  // KDS always defaults visually to high-contrast Dark Mode surfaces (#0D1F16 / #132B1E / #F4FAF6)
  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#0D1F16] text-[#F4FAF6]">
      {/* KDS Controls Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#1A3D2A] bg-[#132B1E] px-3 py-2.5">
        <div className="flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setStationFilter("all")}
            className={`h-10 shrink-0 rounded-xl border px-3.5 text-xs font-bold transition-colors ${
              stationFilter === "all"
                ? "border-[#2E9B4F] bg-[#2E9B4F] text-white"
                : "border-[#1A3D2A] bg-[#0D1F16] text-[#F4FAF6]/80 hover:text-white"
            }`}
          >
            Todas as Praças
          </button>
          {stations.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStationFilter(st.id)}
              className={`h-10 shrink-0 rounded-xl border px-3.5 text-xs font-bold transition-colors ${
                stationFilter === st.id
                  ? "border-[#2E9B4F] bg-[#2E9B4F] text-white"
                  : "border-[#1A3D2A] bg-[#0D1F16] text-[#F4FAF6]/80 hover:text-white"
              }`}
            >
              {st.name}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-[#1A3D2A] bg-[#0D1F16] px-3 py-2 text-xs font-bold tabular-nums">
            <span className="text-[#F4FAF6]/70">Fila:</span>
            <span className="text-white">{counts.queued}</span>
            <span className="mx-1 text-[#1A3D2A]">|</span>
            <span className="text-amber-400">Preparo:</span>
            <span className="text-amber-400">{counts.inProgress}</span>
            <span className="mx-1 text-[#1A3D2A]">|</span>
            <span className="text-[#2E9B4F]">Prontos:</span>
            <span className="text-[#2E9B4F]">{counts.ready}</span>
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={recalling}
            onClick={() => void handleRecall()}
            className="h-10 border-[#1A3D2A] bg-[#0D1F16] font-bold text-[#F4FAF6] hover:bg-[#1A3D2A] hover:text-white"
          >
            {recalling ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <RotateCcw className="mr-1.5 h-4 w-4" />
            )}
            Recall
          </Button>
        </div>
      </div>

      {/* Tickets Grid readable from 1.5m */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {ticketsQuery.isLoading ? (
          <div className="flex h-full items-center justify-center text-[#F4FAF6]/70">
            <Loader2 className="mr-2 h-6 w-6 animate-spin" />
            Carregando monitor de cozinha...
          </div>
        ) : ticketsQuery.isError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="font-heading text-xl font-bold text-red-400">
              Erro ao carregar fila da cozinha
            </p>
            <p className="text-sm text-[#F4FAF6]/70">
              Não foi possível atualizar as comandas. Tente novamente.
            </p>
            <Button
              variant="outline"
              onClick={() => void ticketsQuery.refetch()}
              className="border-[#2E9B4F] bg-[#132B1E] text-[#F4FAF6] hover:bg-[#1A3D2A]"
            >
              Tentar novamente
            </Button>
          </div>
        ) : tickets.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-[#F4FAF6]/60">
            <ChefHat className="mb-3 h-14 w-14 opacity-40" />
            <p className="font-heading text-2xl font-bold text-[#F4FAF6]">
              Cozinha em dia!
            </p>
            <p className="mt-1 text-sm">Novos pedidos aparecerão aqui em tempo real.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {tickets.map((ticket) => {
              const elapsedSec = Math.max(
                0,
                Math.floor((nowMs - new Date(ticket.firedAt).getTime()) / 1000)
              )
              const targetPrepSec = ticket.station?.targetPrepSeconds ?? 600
              const alertPrepSec = ticket.station?.alertPrepSeconds ?? 1200
              const slaHeaderClass =
                elapsedSec >= alertPrepSec
                  ? "bg-[#DC2626] text-white"
                  : elapsedSec >= targetPrepSec
                    ? "bg-[#D97706] text-white"
                    : "bg-[#2E9B4F] text-white"

              const ctaLabel =
                ticket.status === "queued"
                  ? "INICIAR PREPARO"
                  : ticket.status === "in_progress"
                    ? "MARCAR PRONTO ✓"
                    : "CONCLUIR"

              const ctaClass =
                ticket.status === "queued"
                  ? "bg-[#006323] hover:bg-[#2E9B4F] text-white"
                  : ticket.status === "in_progress"
                    ? "bg-[#E8762C] hover:bg-[#E8762C]/90 text-white"
                    : "bg-[#16A34A] hover:bg-[#16A34A]/90 text-white"

              const isBusy = busyTicketId === ticket.id

              return (
                <article
                  key={ticket.id}
                  className="flex min-h-[260px] flex-col overflow-hidden rounded-2xl border border-[#1A3D2A] bg-[#132B1E] shadow-lg"
                >
                  {/* SLA Header Semaphore */}
                  <header
                    className={`flex items-center justify-between px-4 py-2.5 ${slaHeaderClass}`}
                  >
                    <div>
                      <p className="font-heading text-xl font-extrabold leading-none tabular-nums">
                        #{ticket.orderNumberSnapshot}
                      </p>
                      <p className="mt-0.5 text-xs font-bold uppercase tracking-wide opacity-95">
                        {ticket.tableLabelSnapshot ||
                          ticket.customerLabelSnapshot ||
                          CHANNEL_LABEL[ticket.channelSnapshot] ||
                          ticket.channelSnapshot}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 rounded-lg bg-black/25 px-2.5 py-1 font-heading text-lg font-extrabold tabular-nums">
                      <Clock className="h-4 w-4" />
                      {formatMmSs(elapsedSec)}
                    </div>
                  </header>

                  {/* Ticket Items */}
                  <div className="flex-1 space-y-3 p-4">
                    {(ticket.items ?? []).map((item) => {
                      const name =
                        item.productName || item.productNameSnapshot || "Item"
                      const qty = formatQty(item.quantityMillis ?? 1000)
                      const isCanceled =
                        item.status === "canceled" || item.kdsStatus === "canceled"
                      return (
                        <div
                          key={item.id}
                          className={`border-b border-[#1A3D2A] pb-2.5 last:border-b-0 last:pb-0 ${
                            isCanceled ? "opacity-75" : ""
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <p
                              className={`font-heading text-[19px] font-extrabold leading-snug ${
                                isCanceled
                                  ? "text-red-400 line-through decoration-red-500 decoration-2"
                                  : "text-[#F4FAF6]"
                              }`}
                            >
                              <span
                                className={`mr-1.5 tabular-nums ${
                                  isCanceled ? "text-red-400" : "text-[#2E9B4F]"
                                }`}
                              >
                                {qty}x
                              </span>
                              {name}
                            </p>
                            {isCanceled && (
                              <span className="rounded bg-red-600 px-2 py-0.5 text-[11px] font-extrabold tracking-wider text-white">
                                CANCELADO
                              </span>
                            )}
                          </div>
                          {(item.modifiers ?? []).map((mod, idx) => (
                            <p
                              key={idx}
                              className={`mt-0.5 pl-4 text-sm font-extrabold uppercase tracking-wide ${
                                isCanceled
                                  ? "text-red-400/80 line-through"
                                  : "text-[#E8762C]"
                              }`}
                            >
                              » {mod.quantity > 1 ? `${mod.quantity}x ` : ""}
                              {mod.nameSnapshot}
                            </p>
                          ))}
                          {item.notes && (
                            <p
                              className={`mt-0.5 pl-4 text-sm font-extrabold uppercase tracking-wide ${
                                isCanceled
                                  ? "text-red-400/80 line-through"
                                  : "text-[#E8762C]"
                              }`}
                            >
                              » {item.notes}
                            </p>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {/* Giant Footer CTA */}
                  <footer className="p-3 pt-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAdvanceStatus(ticket)}
                      className={`flex h-14 w-full items-center justify-center gap-2 rounded-xl font-heading text-base font-extrabold tracking-wide transition-all active:scale-[0.98] disabled:opacity-60 ${ctaClass}`}
                    >
                      {isBusy ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : ticket.status === "queued" ? (
                        <Play className="h-5 w-5" />
                      ) : (
                        <Check className="h-5 w-5" />
                      )}
                      {ctaLabel}
                    </button>
                  </footer>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
