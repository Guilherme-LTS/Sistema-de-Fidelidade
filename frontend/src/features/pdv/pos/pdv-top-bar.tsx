"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import {
  AlertTriangle,
  ArrowLeft,
  ChefHat,
  History,
  KeyRound,
  LayoutGrid,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  Wallet,
  WifiOff,
} from "lucide-react"
import { useTheme } from "next-themes"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useAuth } from "@/lib/auth/auth-context"
import { formatCentsBRL } from "../pdv.types"
import type {
  OfflineCashMovementPayload,
  OfflineCounterSalePayload,
} from "../lib/offline-store"
import { usePdv } from "./pdv-context"

function PontusDotMark() {
  const opacities = [1, 0.72, 0.42, 0.72, 1, 0.72, 0.42, 0.72, 0.9]
  return (
    <span className="grid h-7 w-7 shrink-0 grid-cols-3 gap-[2.5px] rounded-lg bg-primary/10 p-1.5">
      {opacities.map((op, i) => (
        <span
          key={i}
          className="rounded-full bg-primary"
          style={{ opacity: op }}
        />
      ))}
    </span>
  )
}

export function PdvTopBar() {
  const pathname = usePathname()
  const router = useRouter()
  const { user, logout } = useAuth()
  const { theme, setTheme } = useTheme()
  const {
    activeTerminal,
    activeShift,
    activeOperator,
    isOnline,
    isSyncing,
    pendingOpsCount,
    failedOps,
    failedOpsCount,
    dlqOpen,
    setDlqOpen,
    retryFailedOp,
    discardFailedOp,
    syncNow,
    openCashModal,
    setPinModalOpen,
    cartHasItems,
    soundMuted,
    toggleSoundMuted,
    occupiedTablesCount,
    activeKdsCount,
  } = usePdv()

  const [mounted, setMounted] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [confirmAdminOpen, setConfirmAdminOpen] = useState(false)
  const [pendingNavHref, setPendingNavHref] = useState<string | null>(null)
  const [discardOpId, setDiscardOpId] = useState<string | null>(null)

  useEffect(() => {
    setMounted(true)
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener("fullscreenchange", onFs)
    return () => document.removeEventListener("fullscreenchange", onFs)
  }, [])

  const role = user?.role
  const isKitchenRole = role === "cozinha"
  const isWaiterRole = role === "garcom"
  const hideAdminLink = isKitchenRole || isWaiterRole
  const hideCashButton = isKitchenRole || isWaiterRole
  const operatorDisplayName = activeOperator?.name?.trim() || "Operador"
  const isDark = mounted && theme === "dark"

  const handleToggleFullscreen = () => {
    if (typeof document === "undefined") return
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {})
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {})
    }
  }

  const handleAdminClick = () => {
    if (cartHasItems) {
      setConfirmAdminOpen(true)
      return
    }
    router.push("/admin/dashboard")
  }

  const allNavTabs = [
    { href: "/pdv", label: "Balcão", icon: ShoppingBag, exact: true, badge: 0 },
    {
      href: "/pdv/mesas",
      label: "Mesas",
      icon: LayoutGrid,
      exact: false,
      badge: occupiedTablesCount,
    },
    { href: "/pdv/historico", label: "Histórico", icon: History, exact: false, badge: 0 },
    {
      href: "/kds",
      label: "KDS",
      icon: ChefHat,
      exact: false,
      badge: activeKdsCount,
    },
  ]

  const navTabs = isKitchenRole
    ? allNavTabs.filter((tab) => tab.href === "/kds")
    : isWaiterRole
      ? allNavTabs.filter((tab) => tab.href === "/pdv/mesas" || tab.href === "/pdv")
      : allNavTabs

  const isTabActive = (href: string, exact: boolean) =>
    exact ? pathname === href : pathname?.startsWith(href)

  return (
    <>
      <header className="relative z-30 flex h-12 w-full shrink-0 items-center justify-between gap-2 border-b bg-card px-2 sm:px-3">
        {/* Left: Back to Admin / Logout + Logo + Quick Tabs */}
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          {!hideAdminLink ? (
            <button
              type="button"
              onClick={handleAdminClick}
              title="Voltar ao Admin"
              className="flex h-9 shrink-0 items-center gap-1 rounded-lg border px-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Admin</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void logout()}
              title="Sair da conta"
              className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-destructive/30 px-2 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/10"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          )}

          <PontusDotMark />

          <nav className="flex shrink-0 items-center gap-1" aria-label="Navegação PDV">
            {navTabs.map((tab) => {
              const active = isTabActive(tab.href, tab.exact)
              const Icon = tab.icon
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  onClick={(e) => {
                    if (cartHasItems && pathname === "/pdv" && tab.href !== "/pdv") {
                      e.preventDefault()
                      setPendingNavHref(tab.href)
                    }
                  }}
                  className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors lg:px-3 lg:text-sm ${
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="hidden sm:inline">{tab.label}</span>
                  {tab.badge > 0 && (
                    <span
                      className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ${
                        active
                          ? "bg-white/25 text-white"
                          : "bg-accent/15 text-[#C25614] dark:text-accent"
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </Link>
              )
            })}
          </nav>
        </div>

        {/* Center: Network Status Pill + Shift Pill */}
        <div className="hidden items-center gap-2 lg:flex">
          <button
            type="button"
            onClick={() => {
              if (isOnline && pendingOpsCount > 0) void syncNow()
            }}
            title={
              !isOnline
                ? "Sem internet — modo contingência local ativo"
                : pendingOpsCount > 0
                  ? "Clique para sincronizar fila pendente"
                  : "Conectado em tempo real"
            }
            className={`flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors ${
              !isOnline
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : isSyncing || pendingOpsCount > 0
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                  : "border-success/30 bg-success/10 text-success"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                !isOnline
                  ? "bg-destructive"
                  : isSyncing || pendingOpsCount > 0
                    ? "animate-pulse bg-amber-500"
                    : "bg-success"
              }`}
            />
            {!isOnline
              ? "Offline"
              : isSyncing || pendingOpsCount > 0
                ? `Sincronizando (${pendingOpsCount})`
                : "Online"}
            {isSyncing && <RefreshCw className="h-3 w-3 animate-spin" />}
          </button>

          {hideCashButton ? (
            <div className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border bg-muted/50 px-2.5 text-xs font-medium text-foreground">
              <span className="shrink-0 font-bold tabular-nums">{activeTerminal?.code || "PDV"}</span>
              <span className="text-muted-foreground">•</span>
              <span className="max-w-[110px] truncate">{operatorDisplayName}</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={openCashModal}
              className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border bg-muted/50 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <span className="shrink-0 font-bold tabular-nums">{activeTerminal?.code || "PDV"}</span>
              <span className="text-muted-foreground">•</span>
              <span className={activeShift ? "font-semibold text-success" : "font-semibold text-destructive"}>
                {activeShift ? "Aberto" : "Fechado"}
              </span>
              <span className="text-muted-foreground hidden xl:inline">•</span>
              <span className="hidden max-w-[130px] truncate xl:inline">{operatorDisplayName}</span>
            </button>
          )}
        </div>

        {/* Right: DLQ badge, Cash [F8], Mute, Theme, Fullscreen, PIN Switch */}
        <div className="flex shrink-0 items-center gap-1">
          {failedOpsCount > 0 && (
            <button
              type="button"
              onClick={() => setDlqOpen(true)}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-2.5 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/20"
              title="Ver operações offline com erro"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="tabular-nums">{failedOpsCount} erro(s) offline</span>
            </button>
          )}

          {!hideCashButton && (
            <button
              type="button"
              onClick={openCashModal}
              className="flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
              title="Gestão de Caixa (F8)"
            >
              <Wallet className="h-4 w-4 text-primary" />
              <span className="hidden xl:inline">Caixa</span>
              <kbd className="hidden rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground xl:inline">
                F8
              </kbd>
            </button>
          )}

          <button
            type="button"
            onClick={toggleSoundMuted}
            aria-label={soundMuted ? "Ativar som do leitor" : "Silenciar som do leitor"}
            title={soundMuted ? "Som silenciado" : "Bip do leitor ativo"}
            className="hidden h-9 w-9 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:flex"
          >
            {soundMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            aria-label="Alternar tema claro ou escuro"
            title={isDark ? "Modo Claro" : "Modo Escuro"}
            className="flex h-9 w-9 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
            title={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
            className="hidden h-9 w-9 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:flex"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setPinModalOpen(true)}
            aria-label="Trocar operador por PIN"
            title="Troca rápida por PIN (Alt+L)"
            className="flex h-9 items-center gap-1 rounded-lg border px-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <KeyRound className="h-4 w-4" />
            <span className="hidden lg:inline">PIN</span>
          </button>

          {!hideAdminLink && (
            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Sair da conta"
              title="Sair da conta"
              className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-destructive/30 px-2 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/10"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden xl:inline">Sair</span>
            </button>
          )}
        </div>

        {/* Thin 3px Barberpole syncing indicator */}
        {(isSyncing || (isOnline && pendingOpsCount > 0)) && (
          <div
            aria-hidden="true"
            className="animate-barberpole absolute right-0 bottom-0 left-0 h-[3px]"
            style={{
              backgroundImage:
                "linear-gradient(45deg, #E8762C 25%, #F59E0B 25%, #F59E0B 50%, #E8762C 50%, #E8762C 75%, #F59E0B 75%, #F59E0B)",
              backgroundSize: "1rem 1rem",
            }}
          />
        )}
      </header>

      {/* Non-blocking 28px Offline Contingency Banner */}
      {!isOnline && (
        <div
          role="status"
          className="flex min-h-[28px] shrink-0 items-center justify-center gap-2 bg-destructive px-3 py-1 text-center text-[11px] font-semibold text-white sm:text-xs"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate tabular-nums">
            Sem internet — Vendas em dinheiro/POS e impressão local continuam funcionando. Fila:{" "}
            {pendingOpsCount} pedido(s). Resgate de cashback/pontos pausado offline.
          </span>
        </div>
      )}

      <Dialog open={dlqOpen} onOpenChange={setDlqOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              Operações offline com erro ({failedOpsCount})
            </DialogTitle>
            <DialogDescription>
              Revise as operações que falharam ao sincronizar. Você pode reenviar no turno atual
              ou descartar definitivamente.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {failedOps.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                Nenhuma operação pendente de revisão.
              </p>
            ) : (
              failedOps.map((op) => {
                const isSale = op.type === "COUNTER_SALE_COMMIT"
                const salePayload = isSale ? (op.payload as OfflineCounterSalePayload) : null
                const movementPayload = !isSale
                  ? (op.payload as OfflineCashMovementPayload)
                  : null
                const formattedDate = new Date(op.createdAt).toLocaleString("pt-BR", {
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                })
                return (
                  <div
                    key={op.opId}
                    className="rounded-lg border border-destructive/30 bg-destructive/5 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-foreground">
                          {isSale ? "Venda de Balcão" : "Movimentação de Caixa"}
                        </div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                          {formattedDate}
                          {salePayload ? ` • Total: ${formatCentsBRL(salePayload.totalCents)}` : ""}
                          {movementPayload
                            ? ` • Valor: ${formatCentsBRL(movementPayload.amountCents)}`
                            : ""}
                        </div>
                      </div>
                    </div>

                    {op.lastError && (
                      <p className="mt-2 rounded bg-background/80 px-2 py-1.5 text-xs text-destructive">
                        {op.lastError}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setDiscardOpId(op.opId)}
                        className="flex h-8 items-center gap-1 rounded-md border border-destructive/30 px-2.5 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Descartar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void retryFailedOp(op.opId, activeShift?.id ?? null)
                        }}
                        className="flex h-8 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reenviar no turno atual
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmAdminOpen} onOpenChange={setConfirmAdminOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Existem itens no carrinho atual</AlertDialogTitle>
            <AlertDialogDescription>
              Ao voltar para o painel administrativo, o carrinho local não finalizado poderá ser
              perdido. Deseja realmente sair da frente de caixa?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuar no PDV</AlertDialogCancel>
            <AlertDialogAction onClick={() => router.push("/admin/dashboard")}>
              Voltar ao Admin
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingNavHref !== null}
        onOpenChange={(open) => {
          if (!open) setPendingNavHref(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Há itens não salvos no carrinho</AlertDialogTitle>
            <AlertDialogDescription>
              Sair da frente de caixa agora pode descartar os itens não finalizados. Deseja navegar
              mesmo assim?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Permanecer no Balcão</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pendingNavHref
                setPendingNavHref(null)
                if (target) router.push(target)
              }}
            >
              Sair mesmo assim
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={discardOpId !== null}
        onOpenChange={(open) => {
          if (!open) setDiscardOpId(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Descartar operação offline?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta operação será removida permanentemente da fila local e não será enviada ao
              servidor.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const id = discardOpId
                setDiscardOpId(null)
                if (id) void discardFailedOp(id)
              }}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Descartar permanentemente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
