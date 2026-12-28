"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Check, Minus, Plus } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { formatCentsBRL } from "../pdv.api"
import type { PdvModifierGroup, PdvProduct } from "../pdv.types"
import { QUICK_OBS_CHIPS } from "./pdv-order-actions"

export interface SelectedModifierEntry {
  modifierOptionId: string
  nameSnapshot: string
  priceDeltaCents: number
  quantity: number
}

export interface CustomizedCartSelection {
  product: PdvProduct
  quantity: number
  modifiers: SelectedModifierEntry[]
  notes: string
}

export function isFractionalUnit(unit?: string | null): boolean {
  const u = (unit ?? "").toUpperCase()
  return u === "KG" || u === "G" || u === "L"
}

function parseDecimalPtBr(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, "").replace(",", ".")
  const n = Number.parseFloat(cleaned)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.round(n * 1000) / 1000
}

function formatDecimalPtBr(value: number): string {
  return value.toFixed(3).replace(".", ",")
}

interface CustomizationModalProps {
  open: boolean
  product: PdvProduct | null
  allModifierGroups: PdvModifierGroup[]
  maxAllowedQuantity?: number | null
  initialSelection?: {
    quantity: number
    modifiers: SelectedModifierEntry[]
    notes: string
  } | null
  onClose: () => void
  onConfirm: (selection: CustomizedCartSelection) => void
}

export function CustomizationModal({
  open,
  product,
  allModifierGroups,
  maxAllowedQuantity,
  initialSelection,
  onClose,
  onConfirm,
}: CustomizationModalProps) {
  const groups = useMemo<PdvModifierGroup[]>(() => {
    if (!product) return []
    const base =
      product.modifierGroups && product.modifierGroups.length > 0
        ? product.modifierGroups.filter((g) => g.isActive)
        : product.modifierGroupIds && product.modifierGroupIds.length > 0
          ? allModifierGroups.filter(
              (g) => g.isActive && new Set(product.modifierGroupIds).has(g.id)
            )
          : []
    return [...base].sort((a, b) => {
      const aReq = a.minSelect > 0 ? 0 : 1
      const bReq = b.minSelect > 0 ? 0 : 1
      return aReq - bReq
    })
  }, [product, allModifierGroups])

  // Step index: 0..groups.length-1 are modifier groups, groups.length is Observations
  const isFractional = isFractionalUnit(product?.unit)
  const [stepIdx, setStepIdx] = useState(0)
  const [quantity, setQuantity] = useState(1)
  const [weightInput, setWeightInput] = useState("1,000")
  const [selectedByGroup, setSelectedByGroup] = useState<
    Record<string, Record<string, number>>
  >({})
  const [notes, setNotes] = useState("")
  const advanceTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (!open || !product) return
    const nextFractional = isFractionalUnit(product.unit)
    const initialQty = initialSelection?.quantity ?? (nextFractional ? (product.unit === "G" ? 250 : 0.5) : 1)
    setStepIdx(0)
    setQuantity(initialQty)
    setWeightInput(nextFractional ? formatDecimalPtBr(initialQty) : String(Math.round(initialQty)))
    setNotes(initialSelection?.notes ?? "")

    const initialMap: Record<string, Record<string, number>> = {}
    if (initialSelection?.modifiers && initialSelection.modifiers.length > 0) {
      for (const group of groups) {
        const groupEntries: Record<string, number> = {}
        for (const opt of group.options) {
          const found = initialSelection.modifiers.find(
            (m) => m.modifierOptionId === opt.id
          )
          if (found) groupEntries[opt.id] = found.quantity
        }
        initialMap[group.id] = groupEntries
      }
    }
    setSelectedByGroup(initialMap)

    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current)
      }
    }
  }, [open, product, groups, initialSelection])

  const getGroupCount = useCallback(
    (groupId: string) =>
      Object.values(selectedByGroup[groupId] ?? {}).reduce((a, b) => a + b, 0),
    [selectedByGroup]
  )

  const isGroupComplete = useCallback(
    (group: PdvModifierGroup) => getGroupCount(group.id) >= group.minSelect,
    [getGroupCount]
  )

  const allRequiredComplete = groups.every(isGroupComplete)

  const selectedModifiers = useMemo<SelectedModifierEntry[]>(() => {
    const out: SelectedModifierEntry[] = []
    for (const group of groups) {
      const groupSel = selectedByGroup[group.id] ?? {}
      for (const opt of group.options) {
        const qty = groupSel[opt.id] ?? 0
        if (qty > 0) {
          out.push({
            modifierOptionId: opt.id,
            nameSnapshot: opt.name,
            priceDeltaCents: opt.priceDeltaCents,
            quantity: qty,
          })
        }
      }
    }
    return out
  }, [groups, selectedByGroup])

  const unitTotalCents = useMemo(() => {
    if (!product) return 0
    const modSum = selectedModifiers.reduce(
      (sum, m) => sum + m.priceDeltaCents * m.quantity,
      0
    )
    return product.priceCents + modSum
  }, [product, selectedModifiers])

  const lineTotalCents = Math.round(unitTotalCents * quantity)
  const exceedsStock =
    maxAllowedQuantity !== null &&
    maxAllowedQuantity !== undefined &&
    quantity > maxAllowedQuantity + 1e-6

  const handleSelectSingle = (group: PdvModifierGroup, optionId: string) => {
    setSelectedByGroup((prev) => ({
      ...prev,
      [group.id]: { [optionId]: 1 },
    }))
    // Auto-advance em 100ms para grupos min=1, max=1
    if (group.minSelect === 1 && group.maxSelect === 1) {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current)
      }
      advanceTimerRef.current = window.setTimeout(() => {
        setStepIdx((cur) => (cur < groups.length ? cur + 1 : cur))
      }, 100)
    }
  }

  const handleDeltaMulti = (
    group: PdvModifierGroup,
    optionId: string,
    delta: number
  ) => {
    setSelectedByGroup((prev) => {
      const currentGroup = { ...(prev[group.id] ?? {}) }
      const currentQty = currentGroup[optionId] ?? 0
      const totalSelected = Object.values(currentGroup).reduce((a, b) => a + b, 0)
      const nextQty = currentQty + delta

      if (nextQty < 0) return prev
      if (delta > 0 && !group.allowRepeat && nextQty > 1) return prev
      if (delta > 0 && group.maxSelect > 0 && totalSelected >= group.maxSelect) {
        return prev
      }

      if (nextQty === 0) {
        delete currentGroup[optionId]
      } else {
        currentGroup[optionId] = nextQty
      }

      return { ...prev, [group.id]: currentGroup }
    })
  }

  const toggleObsChip = (chip: string) => {
    setNotes((prev) => {
      const parts = prev
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean)
      const idx = parts.findIndex((p) => p.toLowerCase() === chip.toLowerCase())
      if (idx >= 0) {
        parts.splice(idx, 1)
      } else {
        parts.push(chip)
      }
      return parts.join(", ")
    })
  }

  const handleConfirm = useCallback(() => {
    if (!product) return
    if (quantity <= 0) return
    if (exceedsStock) return
    if (!allRequiredComplete) {
      const firstIncomplete = groups.findIndex((g) => !isGroupComplete(g))
      if (firstIncomplete >= 0) setStepIdx(firstIncomplete)
      return
    }
    onConfirm({
      product,
      quantity,
      modifiers: selectedModifiers,
      notes: notes.trim(),
    })
    onClose()
  }, [product, quantity, exceedsStock, allRequiredComplete, groups, isGroupComplete, onConfirm, selectedModifiers, notes, onClose])

  // Enter submits when ready
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "Enter" &&
        allRequiredComplete &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault()
        handleConfirm()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, allRequiredComplete, handleConfirm])

  if (!product) return null

  const activeGroup = stepIdx < groups.length ? groups[stepIdx] : null
  const isObsStep = stepIdx === groups.length

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle className="font-heading text-lg font-bold">
            PERSONALIZAR: {product.name}{" "}
            <span className="text-sm font-medium text-muted-foreground tabular-nums">
              (Base {formatCentsBRL(product.priceCents)})
            </span>
          </DialogTitle>
        </DialogHeader>

        {/* Horizontal Step Pills */}
        <div className="flex items-center gap-2 overflow-x-auto border-b bg-muted/30 px-5 py-2.5">
          {groups.map((g, idx) => {
            const count = getGroupCount(g.id)
            const done = isGroupComplete(g)
            const active = stepIdx === idx
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setStepIdx(idx)}
                className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : done
                      ? "border-success/40 bg-success/10 text-success"
                      : "bg-card text-foreground hover:bg-muted"
                }`}
              >
                {done && g.minSelect > 0 && <Check className="h-3.5 w-3.5" />}
                <span>
                  {idx + 1}. {g.name}
                </span>
                {g.maxSelect > 1 && (
                  <span className="tabular-nums opacity-80">
                    ({count}/{g.maxSelect})
                  </span>
                )}
                {g.minSelect > 0 && !done && (
                  <span className="text-accent">*</span>
                )}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setStepIdx(groups.length)}
            className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
              isObsStep
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card text-foreground hover:bg-muted"
            }`}
          >
            {groups.length + 1}. Obs.
          </button>
        </div>

        {/* Step Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeGroup && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-heading text-base font-bold text-foreground">
                  {activeGroup.name}
                </h3>
                <span className="text-xs font-semibold text-muted-foreground">
                  {activeGroup.minSelect === 1 && activeGroup.maxSelect === 1
                    ? "Escolha 1 opção (avança automaticamente)"
                    : `Mín. ${activeGroup.minSelect} • Máx. ${activeGroup.maxSelect}`}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {activeGroup.options
                  .filter((o) => o.isActive)
                  .sort((a, b) => a.sortOrder - b.sortOrder)
                  .map((opt) => {
                    const selectedQty =
                      selectedByGroup[activeGroup.id]?.[opt.id] ?? 0
                    const isSingle =
                      activeGroup.minSelect === 1 && activeGroup.maxSelect === 1
                    const unavailable = !opt.isAvailable

                    if (isSingle) {
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={unavailable}
                          onClick={() =>
                            handleSelectSingle(activeGroup, opt.id)
                          }
                          className={`flex min-h-[56px] items-center justify-between rounded-xl border p-3.5 text-left transition-all ${
                            selectedQty > 0
                              ? "border-primary bg-primary/10 ring-1 ring-primary"
                              : "bg-card hover:bg-muted/60"
                          } ${unavailable ? "cursor-not-allowed opacity-45" : ""}`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                                selectedQty > 0
                                  ? "border-primary bg-primary text-white"
                                  : "border-muted-foreground/40"
                              }`}
                            >
                              {selectedQty > 0 && <Check className="h-3 w-3" />}
                            </span>
                            <span className="font-medium text-foreground">
                              {opt.name}
                            </span>
                          </div>
                          {opt.priceDeltaCents > 0 && (
                            <span className="text-sm font-bold tabular-nums text-primary">
                              +{formatCentsBRL(opt.priceDeltaCents)}
                            </span>
                          )}
                        </button>
                      )
                    }

                    return (
                      <div
                        key={opt.id}
                        className={`flex min-h-[60px] items-center justify-between gap-2 rounded-xl border p-3 ${
                          selectedQty > 0
                            ? "border-primary bg-primary/5"
                            : "bg-card"
                        } ${unavailable ? "opacity-45" : ""}`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {opt.name}
                          </p>
                          <p className="text-xs font-medium tabular-nums text-muted-foreground">
                            {unavailable
                              ? "ESGOTADO"
                              : opt.priceDeltaCents > 0
                                ? `+${formatCentsBRL(opt.priceDeltaCents)}`
                                : "Incluso"}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={unavailable || selectedQty === 0}
                            onClick={() =>
                              handleDeltaMulti(activeGroup, opt.id, -1)
                            }
                            aria-label={`Remover ${opt.name}`}
                            className="flex h-11 w-11 items-center justify-center rounded-xl border bg-background hover:bg-muted disabled:opacity-40"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="w-6 text-center text-sm font-bold tabular-nums">
                            {selectedQty}
                          </span>
                          <button
                            type="button"
                            disabled={
                              unavailable ||
                              getGroupCount(activeGroup.id) >= activeGroup.maxSelect ||
                              (!activeGroup.allowRepeat && selectedQty >= 1)
                            }
                            onClick={() =>
                              handleDeltaMulti(activeGroup, opt.id, 1)
                            }
                            aria-label={`Adicionar ${opt.name}`}
                            className="flex h-11 w-11 items-center justify-center rounded-xl border bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
              </div>
            </div>
          )}

          {isObsStep && (
            <div className="space-y-4">
              {isFractional && (
                <div className="space-y-2.5 rounded-xl border border-primary/30 bg-primary/5 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-foreground">
                      Informe o peso / quantidade ({product.unit})
                    </p>
                    <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                      {formatCentsBRL(product.priceCents)} / {product.unit}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const step = product.unit === "G" ? 50 : 0.1
                        const next = Math.max(0.001, Math.round((quantity - step) * 1000) / 1000)
                        setQuantity(next)
                        setWeightInput(formatDecimalPtBr(next))
                      }}
                      className="flex h-11 w-14 shrink-0 items-center justify-center rounded-xl border bg-background text-xs font-bold hover:bg-muted"
                    >
                      {product.unit === "G" ? "-50g" : "-0,1"}
                    </button>
                    <Input
                      inputMode="decimal"
                      aria-label={`Peso ou quantidade em ${product.unit}`}
                      value={weightInput}
                      onChange={(e) => {
                        setWeightInput(e.target.value)
                        setQuantity(parseDecimalPtBr(e.target.value))
                      }}
                      onBlur={() => {
                        if (quantity > 0) setWeightInput(formatDecimalPtBr(quantity))
                      }}
                      placeholder={product.unit === "G" ? "250" : "0,350"}
                      className="h-12 flex-1 bg-background text-center font-heading text-xl font-bold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const step = product.unit === "G" ? 50 : 0.1
                        const next = Math.round((quantity + step) * 1000) / 1000
                        setQuantity(next)
                        setWeightInput(formatDecimalPtBr(next))
                      }}
                      className="flex h-11 w-14 shrink-0 items-center justify-center rounded-xl border bg-background text-xs font-bold hover:bg-muted"
                    >
                      {product.unit === "G" ? "+50g" : "+0,1"}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(product.unit === "G" ? [100, 250, 500, 1000] : [0.25, 0.35, 0.5, 1]).map(
                      (preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setQuantity(preset)
                            setWeightInput(formatDecimalPtBr(preset))
                          }}
                          className={`rounded-full border px-3 py-1 text-xs font-semibold tabular-nums transition-colors ${
                            Math.abs(quantity - preset) < 0.0005
                              ? "border-primary bg-primary text-primary-foreground"
                              : "bg-background hover:bg-muted"
                          }`}
                        >
                          {product.unit === "G"
                            ? `${preset}g`
                            : `${formatDecimalPtBr(preset)} ${product.unit}`}
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Observações rápidas (1 toque)
                </p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_OBS_CHIPS.map((chip) => {
                    const active = notes
                      .toLowerCase()
                      .includes(chip.toLowerCase())
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => toggleObsChip(chip)}
                        className={`h-11 rounded-full border px-4 text-sm font-semibold transition-colors ${
                          active
                            ? "border-accent bg-accent text-white"
                            : "bg-card text-foreground hover:bg-muted"
                        }`}
                      >
                        {active ? `✓ ${chip}` : chip}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="item-notes-input"
                  className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  Observação livre para a cozinha
                </label>
                <Input
                  id="item-notes-input"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex.: cortar ao meio, bem passado..."
                  className="h-12"
                />
              </div>
            </div>
          )}
        </div>

        {/* Fixed Footer */}
        <div className="flex flex-col gap-2 border-t bg-card px-5 py-4">
          {exceedsStock && (
            <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive">
              Estoque insuficiente. Disponível:{" "}
              {isFractional
                ? `${formatDecimalPtBr(maxAllowedQuantity ?? 0)} ${product.unit}`
                : `${Math.floor(maxAllowedQuantity ?? 0)} ${product.unit}`}
            </p>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {isFractional ? (
            <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground tabular-nums">
              <span>Qtd:</span>
              <span className="font-heading text-lg font-bold text-foreground">
                {formatDecimalPtBr(quantity)} {product.unit}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-muted-foreground">Qtd:</span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                aria-label="Diminuir quantidade"
                className="flex h-12 w-12 items-center justify-center rounded-xl border bg-background hover:bg-muted"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-8 text-center font-heading text-lg font-bold tabular-nums">
                {quantity}
              </span>
              <button
                type="button"
                disabled={
                  maxAllowedQuantity !== null &&
                  maxAllowedQuantity !== undefined &&
                  quantity + 1 > maxAllowedQuantity + 1e-6
                }
                onClick={() => setQuantity((q) => q + 1)}
                aria-label="Aumentar quantidade"
                className="flex h-12 w-12 items-center justify-center rounded-xl border bg-background hover:bg-muted disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          )}

          <Button
            type="button"
            disabled={!allRequiredComplete || quantity <= 0 || exceedsStock}
            onClick={handleConfirm}
            className="h-14 flex-1 overflow-hidden text-base font-bold sm:max-w-sm"
          >
            <span className="truncate tabular-nums">
              {initialSelection ? "SALVAR ALTERAÇÕES" : "ADICIONAR"} •{" "}
              {formatCentsBRL(lineTotalCents)}
            </span>
            <kbd className="ml-2 hidden shrink-0 rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px] xl:inline-flex">
              ENTER
            </kbd>
          </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
