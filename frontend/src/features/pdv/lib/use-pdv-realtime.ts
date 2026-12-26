"use client"

import { useEffect, useRef } from "react"
import { useQueryClient } from "@tanstack/react-query"
import type { RealtimeChannel } from "@supabase/supabase-js"
import { supabaseAdminClient } from "@/lib/supabase-clients"
import { pdvApi } from "../pdv.api"

export interface UsePdvRealtimeOptions {
  tenantId: string | null | undefined
  terminalId?: string | null
  enabled?: boolean
  onSync?: (source: "kds" | "tables" | "catalog" | "shift" | "reconnect", payload?: unknown) => void
}

export function usePdvRealtime({
  tenantId,
  terminalId,
  enabled = true,
  onSync,
}: UsePdvRealtimeOptions): void {
  const queryClient = useQueryClient()
  const onSyncRef = useRef(onSync)
  const lastSyncedAtRef = useRef<string | undefined>(undefined)
  const syncingDeltaRef = useRef(false)

  useEffect(() => {
    onSyncRef.current = onSync
  }, [onSync])

  useEffect(() => {
    if (!enabled || !tenantId || typeof window === "undefined") return

    const triggerDeltaAndInvalidate = async (
      source: "kds" | "tables" | "catalog" | "shift" | "reconnect",
      payload?: unknown
    ) => {
      if (source === "kds") {
        queryClient.invalidateQueries({ queryKey: ["pdv", "kds"] })
      } else if (source === "tables") {
        queryClient.invalidateQueries({ queryKey: ["pdv", "tables"] })
        queryClient.invalidateQueries({ queryKey: ["pdv", "orders"] })
      } else if (source === "catalog") {
        queryClient.invalidateQueries({ queryKey: ["pdv", "catalog"] })
      } else if (source === "shift") {
        queryClient.invalidateQueries({ queryKey: ["pdv", "shift"] })
        queryClient.invalidateQueries({ queryKey: ["pdv", "orders"] })
      } else if (source === "reconnect" && !syncingDeltaRef.current) {
        syncingDeltaRef.current = true
        try {
          const delta = await pdvApi.getSyncDelta(lastSyncedAtRef.current, {
            skipAuthRedirect: true,
          })
          lastSyncedAtRef.current = delta.serverTime
          queryClient.invalidateQueries({ queryKey: ["pdv"] })
        } catch {
          // Mantém cache local se ainda houver instabilidade
        } finally {
          syncingDeltaRef.current = false
        }
      }

      onSyncRef.current?.(source, payload)
    }

    const channels: RealtimeChannel[] = []

    const subscribeChannel = (
      topic: string,
      source: "kds" | "tables" | "catalog" | "shift"
    ) => {
      const ch = supabaseAdminClient
        .channel(topic)
        .on("broadcast", { event: "*" }, (msg) => {
          void triggerDeltaAndInvalidate(source, msg.payload)
        })
        .subscribe()
      channels.push(ch)
    }

    subscribeChannel(`pdv:tenant:${tenantId}:kds`, "kds")
    subscribeChannel(`pdv:tenant:${tenantId}:tables`, "tables")
    subscribeChannel(`pdv:tenant:${tenantId}:catalog`, "catalog")

    if (terminalId) {
      subscribeChannel(`pdv:tenant:${tenantId}:shift:${terminalId}`, "shift")
    }

    const handleReconnect = () => {
      if (navigator.onLine) {
        void triggerDeltaAndInvalidate("reconnect")
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void triggerDeltaAndInvalidate("reconnect")
      }
    }

    window.addEventListener("online", handleReconnect)
    document.addEventListener("visibilitychange", handleVisibility)

    return () => {
      window.removeEventListener("online", handleReconnect)
      document.removeEventListener("visibilitychange", handleVisibility)
      for (const ch of channels) {
        void supabaseAdminClient.removeChannel(ch)
      }
    }
  }, [tenantId, terminalId, enabled, queryClient])
}
