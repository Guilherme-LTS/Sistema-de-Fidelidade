export function isFractionalUnit(unit?: string | null): boolean {
  const u = (unit ?? "").toUpperCase()
  return u === "KG" || u === "G" || u === "L"
}

export function parseDecimalPtBr(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, "").replace(",", ".")
  const n = Number.parseFloat(cleaned)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.round(n * 1000) / 1000
}

export function formatDecimalPtBr(value: number): string {
  return value.toFixed(3).replace(".", ",")
}

export function parseStockMillis(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return 0
  const parsed = Number.parseFloat(trimmed.replace(",", "."))
  if (!Number.isFinite(parsed)) return null
  return Math.round(parsed * 1000)
}

export function formatStockValue(millis: number, unit: string): string {
  const val = millis / 1000
  const text =
    isFractionalUnit(unit) && !Number.isInteger(val)
      ? val.toFixed(3).replace(".", ",")
      : String(Math.round(val))
  return `${text} ${unit}`
}
