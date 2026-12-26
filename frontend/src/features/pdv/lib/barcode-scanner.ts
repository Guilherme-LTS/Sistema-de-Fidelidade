import { useEffect, useRef } from "react"

export interface ScaleBarcodeConfig {
  prefix?: string
  pluLength?: number
  mode?: "weight" | "price"
}

export interface ParsedScaleBarcode {
  raw: string
  prefix: string
  plu: string
  mode: "weight" | "price"
  /** Peso em miligramas/milésimos de KG (ex.: 0,350 kg = 350 millis) quando mode === "weight" */
  quantityMillis?: number
  /** Valor total em centavos BRL quando mode === "price" */
  totalCents?: number
}

export function isValidEan13CheckDigit(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false
  let sum = 0
  for (let i = 0; i < 12; i++) {
    const digit = Number(code[i])
    sum += i % 2 === 0 ? digit : digit * 3
  }
  const check = (10 - (sum % 10)) % 10
  return check === Number(code[12])
}

/**
 * Parser EAN-13 Prefixo 2 (etiquetas de balança peso/preço usadas no Brasil).
 * Formato padrão: 2 + PPPPP (PLU 5 dígitos) + VVVVVV (6 dígitos: gramas ou centavos) + D (dígito verificador).
 */
export function parseScaleEan13Barcode(
  code: string,
  config?: ScaleBarcodeConfig
): ParsedScaleBarcode | null {
  const digits = code.replace(/\D/g, "")
  const prefix = config?.prefix ?? "2"
  const pluLength = config?.pluLength ?? 5
  const mode = config?.mode ?? "price"

  if (digits.length !== 13 || !digits.startsWith(prefix)) return null
  if (!isValidEan13CheckDigit(digits)) return null

  const pluStart = prefix.length
  const pluEnd = pluStart + pluLength
  const valueEnd = 12

  if (pluEnd >= valueEnd) return null

  const plu = digits.slice(pluStart, pluEnd)
  const rawVal = Number(digits.slice(pluEnd, valueEnd))
  if (!Number.isFinite(rawVal) || rawVal <= 0) return null

  if (mode === "weight") {
    return {
      raw: digits,
      prefix,
      plu,
      mode: "weight",
      // Etiqueta padrão traz gramas (5 dígitos = g, ou 6 dígitos = g) -> millis de KG (1 kg = 1000 millis)
      quantityMillis: Math.max(1, rawVal),
    }
  }

  return {
    raw: digits,
    prefix,
    plu,
    mode: "price",
    totalCents: rawVal,
  }
}

let sharedAudioCtx: AudioContext | null = null

export function playScannerBeep(kind: "ok" | "error", muted = false): void {
  if (typeof window === "undefined") return
  if (kind === "ok" && typeof navigator !== "undefined" && navigator.vibrate) {
    try {
      navigator.vibrate(15)
    } catch {
      // Ignora em desktop
    }
  }
  if (muted) return
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx()
    }
    const ctx = sharedAudioCtx
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {})
    }

    const playTone = (freq: number, startOffset: number, duration: number, gainPeak: number) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = kind === "ok" ? "sine" : "square"
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset)
      gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + startOffset + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(ctx.currentTime + startOffset)
      osc.stop(ctx.currentTime + startOffset + duration + 0.02)
    }

    if (kind === "ok") {
      playTone(880, 0, 0.08, 0.08)
    } else {
      playTone(240, 0, 0.09, 0.06)
      playTone(240, 0.12, 0.09, 0.06)
    }
  } catch {
    // Falha silenciosa se AudioContext for bloqueado
  }
}

function shouldIgnoreTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.dataset.allowBarcode === "true") return false

  const tag = target.tagName.toLowerCase()
  const isTextControl =
    tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable

  if (!isTextControl) return false

  // Se o foco estiver em um input dentro de modal/dialog, nunca interceptar digitação livre
  if (target.closest("[role='dialog'], [aria-modal='true']")) {
    return true
  }

  return true
}

/**
 * Detector global de leitor de código de barras USB HID:
 * rajada de caracteres com intervalo < 35ms + Enter (length >= 6).
 */
export function useBarcodeScanner(onScan: (code: string) => void, enabled = true): void {
  const onScanRef = useRef(onScan)
  useEffect(() => {
    onScanRef.current = onScan
  }, [onScan])

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return

    let buffer = ""
    let lastKeyTime = 0
    let resetTimer: number | null = null

    const clearBuffer = () => {
      buffer = ""
      lastKeyTime = 0
      if (resetTimer !== null) {
        window.clearTimeout(resetTimer)
        resetTimer = null
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return
      if (shouldIgnoreTarget(event.target)) return

      const now = performance.now()
      const delta = lastKeyTime > 0 ? now - lastKeyTime : 0

      if (event.key === "Enter") {
        if (buffer.length >= 6 && (lastKeyTime === 0 || delta < 80)) {
          const scanned = buffer
          clearBuffer()
          event.preventDefault()
          event.stopPropagation()
          onScanRef.current(scanned)
          return
        }
        clearBuffer()
        return
      }

      if (event.key.length === 1) {
        if (buffer.length > 0 && delta > 35) {
          buffer = ""
        }
        buffer += event.key
        lastKeyTime = now

        if (resetTimer !== null) window.clearTimeout(resetTimer)
        resetTimer = window.setTimeout(clearBuffer, 120)
      }
    }

    window.addEventListener("keydown", handleKeyDown, true)
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true)
      clearBuffer()
    }
  }, [enabled])
}
