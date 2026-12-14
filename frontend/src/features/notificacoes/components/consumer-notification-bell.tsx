"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Bell, CheckCheck, Gift, Sparkles, Clock, Megaphone, Trophy } from "lucide-react"
import { formatDistanceToNow } from "date-fns"
import { ptBR } from "date-fns/locale"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import { useConsumerNotifications } from "../hooks/use-notificacoes"
import type { ConsumerNotification } from "../notificacoes.api"

function getNotificationIcon(type: ConsumerNotification["type"]) {
  switch (type) {
    case "POINTS_EARNED":
      return { icon: Sparkles, bg: "bg-primary/10 text-primary" }
    case "REWARD_UNLOCKED":
      return { icon: Trophy, bg: "bg-accent/15 text-accent" }
    case "REWARD_REDEEMED":
      return { icon: Gift, bg: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" }
    case "POINTS_EXPIRING":
      return { icon: Clock, bg: "bg-amber-500/15 text-amber-700 dark:text-amber-400" }
    case "CUSTOM_CAMPAIGN":
    default:
      return { icon: Megaphone, bg: "bg-accent/15 text-accent" }
  }
}

export function ConsumerNotificationBell() {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const { query, markReadMutation, markAllReadMutation } = useConsumerNotifications(true)

  const items = query.data?.items || []
  const unreadCount = query.data?.unreadCount || 0

  const handleItemClick = (item: ConsumerNotification) => {
    if (!item.isRead) {
      markReadMutation.mutate(item.id)
    }
    setOpen(false)
    if (item.metadata?.tenantSlug) {
      router.push(`/painel/${item.metadata.tenantSlug}`)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-9 w-9 rounded-full hover:bg-muted"
          aria-label="Abrir notificações"
        >
          <Bell className="h-5 w-5 text-foreground" />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white shadow-sm">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 sm:w-96 p-0 rounded-2xl shadow-xl border-border">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/70">
          <div>
            <h3 className="text-sm font-bold text-foreground">Notificações</h3>
            <p className="text-[11px] text-muted-foreground">
              {unreadCount > 0
                ? `${unreadCount} ${unreadCount === 1 ? "nova mensagem" : "novas mensagens"}`
                : "Você está em dia"}
            </p>
          </div>
          {unreadCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-primary hover:text-primary hover:bg-primary/10 px-2"
              disabled={markAllReadMutation.isPending}
              onClick={() => markAllReadMutation.mutate()}
            >
              <CheckCheck className="w-3.5 h-3.5 mr-1" />
              Lidas
            </Button>
          )}
        </div>

        <ScrollArea className="max-h-96">
          {items.length === 0 ? (
            <div className="py-10 px-6 text-center space-y-2">
              <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center mx-auto">
                <Bell className="w-5 h-5 text-muted-foreground" />
              </div>
              <p className="text-sm font-medium text-foreground">Nenhuma notificação ainda</p>
              <p className="text-xs text-muted-foreground">
                Seus ganhos de pontos, prêmios desbloqueados e novidades dos restaurantes aparecerão aqui.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {items.map((item) => {
                const { icon: Icon, bg } = getNotificationIcon(item.type)
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleItemClick(item)}
                    className={cn(
                      "w-full text-left px-4 py-3 flex items-start gap-3 transition-colors hover:bg-muted/60 cursor-pointer",
                      !item.isRead && "bg-primary/[0.04]"
                    )}
                  >
                    <div className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", bg)}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className={cn("text-xs leading-snug text-foreground", !item.isRead ? "font-bold" : "font-medium")}>
                          {item.title}
                        </p>
                        {!item.isRead && (
                          <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-accent" />
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                        {item.body}
                      </p>
                      <div className="flex items-center gap-2 text-[10px] text-muted-foreground/80">
                        {item.metadata?.tenantName && (
                          <span className="font-medium text-primary truncate max-w-[140px]">
                            {item.metadata.tenantName}
                          </span>
                        )}
                        <span>
                          {formatDistanceToNow(new Date(item.createdAt), {
                            addSuffix: true,
                            locale: ptBR,
                          })}
                        </span>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}
