"use client"

import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Ban,
  CheckCircle2,
  FolderPlus,
  Layers,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  Wine,
} from "lucide-react"
import { toast } from "sonner"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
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
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { useAuth } from "@/lib/auth/auth-context"
import { formatCentsBRL, parseReaisToCents, pdvApi } from "../pdv.api"
import { formatStockValue, parseStockMillis } from "../lib/pdv-quantity"
import { PdvDisabledCard } from "./pdv-disabled-card"
import type {
  CreateCategoryInput,
  CreateModifierGroupInput,
  CreateProductInput,
  PdvCategory,
  PdvModifierGroup,
  PdvProduct,
  PdvUnit,
} from "../pdv.types"

const CATALOG_KEY = ["pdv", "catalog"]
const STATIONS_KEY = ["pdv", "kds-stations"]

function centsToReaisInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return ""
  return (cents / 100).toFixed(2).replace(".", ",")
}

export function CardapioAdminView() {
  const { user } = useAuth()
  const pdvEnabled = user?.pdv_enabled === true
  const queryClient = useQueryClient()
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all")
  const [search, setSearch] = useState("")
  const [mode86Search, setMode86Search] = useState("")

  // Modals state
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<PdvCategory | null>(null)
  const [catName, setCatName] = useState("")
  const [catColor, setCatColor] = useState("#006323")
  const [catStationId, setCatStationId] = useState("none")

  const [productDialogOpen, setProductDialogOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<PdvProduct | null>(null)
  const [prodName, setProdName] = useState("")
  const [prodCategoryId, setProdCategoryId] = useState("none")
  const [prodPrice, setProdPrice] = useState("")
  const [prodCost, setProdCost] = useState("")
  const [prodUnit, setProdUnit] = useState<PdvUnit>("UN")
  const [prodSku, setProdSku] = useState("")
  const [prodBarcode, setProdBarcode] = useState("")
  const [prodDescription, setProdDescription] = useState("")
  const [prodLoyaltyEligible, setProdLoyaltyEligible] = useState(true)
  const [prodIsAlcoholic, setProdIsAlcoholic] = useState(false)
  const [prodIsAvailable, setProdIsAvailable] = useState(true)
  const [prodModifierGroupIds, setProdModifierGroupIds] = useState<string[]>([])
  const [prodNcm, setProdNcm] = useState("")
  const [prodCest, setProdCest] = useState("")
  const [prodCfop, setProdCfop] = useState("5102")
  const [prodCsosn, setProdCsosn] = useState("102")
  const [prodTrackInventory, setProdTrackInventory] = useState(false)
  const [prodInitialStock, setProdInitialStock] = useState("0")
  const [prodMinStock, setProdMinStock] = useState("0")
  const [stockAdjustDelta, setStockAdjustDelta] = useState("")
  const [stockAdjustReason, setStockAdjustReason] = useState<"restock" | "waste" | "audit_adjust">("restock")

  const [groupDialogOpen, setGroupDialogOpen] = useState(false)
  const [editingGroup, setEditingGroup] = useState<PdvModifierGroup | null>(null)
  const [grpName, setGrpName] = useState("")
  const [grpMin, setGrpMin] = useState("0")
  const [grpMax, setGrpMax] = useState("1")
  const [grpAllowRepeat, setGrpAllowRepeat] = useState(false)
  const [grpOptions, setGrpOptions] = useState<Array<{ id?: string; name: string; price: string }>>([
    { name: "", price: "0,00" },
  ])

  const [deleteTarget, setDeleteTarget] = useState<{
    type: "category" | "product" | "group"
    id: string
    name: string
  } | null>(null)

  const catalogQuery = useQuery({
    queryKey: CATALOG_KEY,
    queryFn: () => pdvApi.getCatalog(),
    enabled: pdvEnabled,
  })

  const stationsQuery = useQuery({
    queryKey: STATIONS_KEY,
    queryFn: () => pdvApi.listKdsStations(),
    enabled: pdvEnabled,
  })

  const invalidateCatalog = async () => {
    await queryClient.invalidateQueries({ queryKey: CATALOG_KEY })
  }

  const seedMutation = useMutation({
    mutationFn: () => pdvApi.seedDemoCatalog(),
    onSuccess: async () => {
      await Promise.all([
        invalidateCatalog(),
        queryClient.invalidateQueries({ queryKey: STATIONS_KEY }),
      ])
      toast.success("Cardápio inicial criado com sucesso!")
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao criar cardápio inicial."),
  })

  const saveCategoryMutation = useMutation({
    mutationFn: (payload: { id?: string; data: CreateCategoryInput }) =>
      payload.id
        ? pdvApi.updateCategory(payload.id, payload.data)
        : pdvApi.createCategory(payload.data),
    onSuccess: async () => {
      await invalidateCatalog()
      setCategoryDialogOpen(false)
      toast.success(editingCategory ? "Categoria atualizada." : "Categoria criada.")
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao salvar categoria."),
  })

  const saveProductMutation = useMutation({
    mutationFn: (payload: { id?: string; data: CreateProductInput }) =>
      payload.id
        ? pdvApi.updateProduct(payload.id, payload.data)
        : pdvApi.createProduct(payload.data),
    onSuccess: async () => {
      await invalidateCatalog()
      setProductDialogOpen(false)
      toast.success(editingProduct ? "Produto atualizado." : "Produto criado.")
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao salvar produto."),
  })

  const adjustStockMutation = useMutation({
    mutationFn: (payload: {
      id: string
      deltaMillis: number
      reason: "restock" | "waste" | "audit_adjust"
    }) =>
      pdvApi.adjustProductStock(payload.id, {
        deltaMillis: payload.deltaMillis,
        reason: payload.reason,
      }),
    onSuccess: async (updated) => {
      setEditingProduct(updated)
      setStockAdjustDelta("")
      await invalidateCatalog()
      toast.success(`Estoque atualizado para ${formatStockValue(updated.stockQuantityMillis, updated.unit)}.`)
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao ajustar estoque."),
  })

  const toggleAvailabilityMutation = useMutation({
    mutationFn: ({ id, isAvailable }: { id: string; isAvailable: boolean }) =>
      pdvApi.setProductAvailability(id, isAvailable),
    onSuccess: async (updated) => {
      await invalidateCatalog()
      toast.success(
        updated.isAvailable
          ? `${updated.name} voltou a ficar disponível.`
          : `${updated.name} pausado (Modo 86).`
      )
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao alterar disponibilidade."),
  })

  const saveGroupMutation = useMutation({
    mutationFn: (payload: { id?: string; data: CreateModifierGroupInput }) =>
      payload.id
        ? pdvApi.updateModifierGroup(payload.id, payload.data)
        : pdvApi.createModifierGroup(payload.data),
    onSuccess: () => {
      invalidateCatalog()
      setGroupDialogOpen(false)
      toast.success(editingGroup ? "Grupo atualizado." : "Grupo criado.")
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao salvar grupo."),
  })

  const deleteMutation = useMutation({
    mutationFn: async (target: { type: "category" | "product" | "group"; id: string }) => {
      if (target.type === "category") return pdvApi.deleteCategory(target.id)
      if (target.type === "product") return pdvApi.deleteProduct(target.id)
      return pdvApi.deleteModifierGroup(target.id)
    },
    onSuccess: (_, target) => {
      invalidateCatalog()
      if (target.type === "category" && selectedCategoryId === target.id) {
        setSelectedCategoryId("all")
      }
      setDeleteTarget(null)
      toast.success("Registro removido com sucesso.")
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao remover registro."),
  })

  const categories = useMemo(() => catalogQuery.data?.categories ?? [], [catalogQuery.data?.categories])
  const products = useMemo(() => catalogQuery.data?.products ?? [], [catalogQuery.data?.products])
  const modifierGroups = catalogQuery.data?.modifierGroups ?? []
  const stations = stationsQuery.data ?? catalogQuery.data?.stations ?? catalogQuery.data?.kdsStations ?? []

  const categoryMap = useMemo(() => {
    const map = new Map<string, PdvCategory>()
    for (const c of categories) map.set(c.id, c)
    return map
  }, [categories])

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase()
    return products.filter((p) => {
      if (selectedCategoryId !== "all" && p.categoryId !== selectedCategoryId) return false
      if (!term) return true
      return (
        p.name.toLowerCase().includes(term) ||
        (p.sku && p.sku.toLowerCase().includes(term)) ||
        (p.barcode && p.barcode.toLowerCase().includes(term))
      )
    })
  }, [products, selectedCategoryId, search])

  const mode86Products = useMemo(() => {
    const term = mode86Search.trim().toLowerCase()
    return products
      .filter((p) => !term || p.name.toLowerCase().includes(term))
      .sort((a, b) => Number(a.isAvailable) - Number(b.isAvailable) || a.name.localeCompare(b.name))
  }, [products, mode86Search])

  const pausedCount = products.filter((p) => !p.isAvailable).length

  const openCategoryModal = (cat?: PdvCategory) => {
    setEditingCategory(cat ?? null)
    setCatName(cat?.name ?? "")
    setCatColor(cat?.color ?? "#006323")
    setCatStationId(cat?.kdsStationId ?? "none")
    setCategoryDialogOpen(true)
  }

  const submitCategory = (e: React.FormEvent) => {
    e.preventDefault()
    if (!catName.trim()) {
      toast.error("Informe o nome da categoria.")
      return
    }
    saveCategoryMutation.mutate({
      id: editingCategory?.id,
      data: {
        name: catName.trim(),
        color: catColor || null,
        kdsStationId: catStationId === "none" ? null : catStationId,
      },
    })
  }

  const openProductModal = (prod?: PdvProduct) => {
    const latest = prod ? (products.find((p) => p.id === prod.id) ?? prod) : undefined
    setEditingProduct(latest ?? null)
    setProdName(latest?.name ?? "")
    setProdCategoryId(latest?.categoryId ?? (selectedCategoryId !== "all" ? selectedCategoryId : "none"))
    setProdPrice(latest ? centsToReaisInput(latest.priceCents) : "")
    setProdCost(centsToReaisInput(latest?.costCents))
    setProdUnit(latest?.unit ?? "UN")
    setProdSku(latest?.sku ?? "")
    setProdBarcode(latest?.barcode ?? "")
    setProdDescription(latest?.description ?? "")
    setProdLoyaltyEligible(latest?.loyaltyEligible ?? true)
    setProdIsAlcoholic(latest?.isAlcoholic ?? false)
    setProdIsAvailable(latest?.isAvailable ?? true)
    setProdModifierGroupIds(
      latest?.modifierGroupIds ?? latest?.modifierGroups?.map((g) => g.id) ?? []
    )
    setProdNcm(latest?.ncm ?? "")
    setProdCest(latest?.cest ?? "")
    setProdCfop(latest?.cfopDefault ?? "5102")
    setProdCsosn(latest?.csosnCst ?? "102")
    setProdTrackInventory(latest?.trackInventory ?? false)
    setProdInitialStock(
      latest ? String((latest.stockQuantityMillis ?? 0) / 1000).replace(".", ",") : "0"
    )
    setProdMinStock(
      latest ? String((latest.minStockMillis ?? 0) / 1000).replace(".", ",") : "0"
    )
    setStockAdjustDelta("")
    setStockAdjustReason("restock")
    setProductDialogOpen(true)
  }

  const submitProduct = (e: React.FormEvent) => {
    e.preventDefault()
    if (!prodName.trim()) {
      toast.error("Informe o nome do produto.")
      return
    }
    const priceCents = parseReaisToCents(prodPrice)
    if (priceCents <= 0) {
      toast.error("Informe um preço de venda maior que zero.")
      return
    }
    const initialStockMillis = parseStockMillis(prodInitialStock)
    const minStockMillis = parseStockMillis(prodMinStock)
    if (prodTrackInventory) {
      if (initialStockMillis === null || initialStockMillis < 0) {
        toast.error("Informe um estoque inicial válido (zero ou positivo).")
        return
      }
      if (minStockMillis === null || minStockMillis < 0) {
        toast.error("Informe um estoque mínimo válido (zero ou positivo).")
        return
      }
    }
    saveProductMutation.mutate({
      id: editingProduct?.id,
      data: {
        name: prodName.trim(),
        categoryId: prodCategoryId === "none" ? null : prodCategoryId,
        priceCents,
        costCents: prodCost.trim() ? parseReaisToCents(prodCost) : null,
        unit: prodUnit,
        sku: prodSku.trim() || null,
        barcode: prodBarcode.trim() || null,
        description: prodDescription.trim() || null,
        loyaltyEligible: prodLoyaltyEligible,
        isAlcoholic: prodIsAlcoholic,
        isAvailable: prodIsAvailable,
        trackInventory: prodTrackInventory,
        ...(!editingProduct && prodTrackInventory
          ? { stockQuantityMillis: initialStockMillis ?? 0 }
          : {}),
        ...(prodTrackInventory ? { minStockMillis: minStockMillis ?? 0 } : {}),
        modifierGroupIds: prodModifierGroupIds,
        ncm: prodNcm.trim() || null,
        cest: prodCest.trim() || null,
        cfopDefault: prodCfop.trim() || "5102",
        csosnCst: prodCsosn.trim() || "102",
      },
    })
  }

  const openGroupModal = (grp?: PdvModifierGroup) => {
    setEditingGroup(grp ?? null)
    setGrpName(grp?.name ?? "")
    setGrpMin(String(grp?.minSelect ?? 0))
    setGrpMax(String(grp?.maxSelect ?? 1))
    setGrpAllowRepeat(grp?.allowRepeat ?? false)
    setGrpOptions(
      grp && grp.options.length > 0
        ? grp.options.map((o) => ({
            id: o.id,
            name: o.name,
            price: centsToReaisInput(o.priceDeltaCents),
          }))
        : [{ name: "", price: "0,00" }]
    )
    setGroupDialogOpen(true)
  }

  const submitGroup = (e: React.FormEvent) => {
    e.preventDefault()
    if (!grpName.trim()) {
      toast.error("Informe o nome do grupo de complementos.")
      return
    }
    const validOptions = grpOptions
      .filter((o) => o.name.trim())
      .map((o, idx) => ({
        ...(o.id ? { id: o.id } : {}),
        name: o.name.trim(),
        priceDeltaCents: parseReaisToCents(o.price),
        sortOrder: idx,
      }))
    if (validOptions.length === 0) {
      toast.error("Adicione pelo menos uma opção ao grupo.")
      return
    }
    const minSelect = Math.max(0, Number(grpMin) || 0)
    const maxSelect = Number(grpMax)
    if (!Number.isFinite(maxSelect) || maxSelect < 1) {
      toast.error("A seleção máxima deve ser pelo menos 1.")
      return
    }
    if (maxSelect < minSelect) {
      toast.error("A seleção máxima não pode ser menor que a seleção mínima.")
      return
    }
    saveGroupMutation.mutate({
      id: editingGroup?.id,
      data: {
        name: grpName.trim(),
        minSelect,
        maxSelect,
        allowRepeat: grpAllowRepeat,
        options: validOptions,
      },
    })
  }

  const toggleProductModifierGroup = (groupId: string) => {
    setProdModifierGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    )
  }

  if (user && !pdvEnabled) {
    return <PdvDisabledCard tenantName={user.tenant_name} />
  }

  if (catalogQuery.isError) {
    return (
      <Card className="p-8 text-center space-y-3">
        <p className="text-sm text-destructive font-medium">Não foi possível carregar o cardápio.</p>
        <Button variant="outline" size="sm" onClick={() => catalogQuery.refetch()}>
          Tentar novamente
        </Button>
      </Card>
    )
  }

  if (!user || catalogQuery.isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner className="h-8 w-8 text-primary" />
      </div>
    )
  }

  const isEmpty = categories.length === 0 && products.length === 0

  return (
    <div className="space-y-6">
      {isEmpty && (
        <Card className="border-primary/25 bg-[#F4FAF6] dark:bg-primary/10">
          <CardContent className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-6">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-heading font-bold text-lg text-foreground">
                <Sparkles className="h-5 w-5 text-accent" />
                Seu cardápio ainda está vazio
              </div>
              <p className="text-sm text-muted-foreground">
                Comece em segundos criando categorias, produtos e complementos de demonstração para testar o PDV.
              </p>
            </div>
            <Button
              onClick={() => seedMutation.mutate()}
              disabled={seedMutation.isPending}
              className="bg-accent text-white hover:bg-accent/90 shrink-0 gap-2"
            >
              {seedMutation.isPending ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
              Criar Cardápio Inicial
            </Button>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="produtos" className="space-y-6">
        <TabsList className="bg-muted/60 p-1">
          <TabsTrigger value="produtos" className="gap-2 data-[state=active]:bg-background">
            <UtensilsCrossed className="h-4 w-4" />
            Produtos &amp; Categorias
          </TabsTrigger>
          <TabsTrigger value="complementos" className="gap-2 data-[state=active]:bg-background">
            <Layers className="h-4 w-4" />
            Grupos de Complementos
          </TabsTrigger>
          <TabsTrigger value="modo86" className="gap-2 data-[state=active]:bg-background">
            <Ban className="h-4 w-4 text-accent" />
            Pausa Rápida (Modo 86)
            {pausedCount > 0 && (
              <Badge className="ml-1 bg-accent text-white hover:bg-accent tabular-nums px-1.5 py-0 text-[10px]">
                {pausedCount}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Produtos & Categorias */}
        <TabsContent value="produtos" className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-[240px_1fr] gap-5">
            {/* Sidebar de Categorias */}
            <Card className="h-fit">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <CardTitle className="text-sm font-bold">Categorias</CardTitle>
                <Button size="sm" variant="outline" className="h-8 gap-1 px-2.5" onClick={() => openCategoryModal()}>
                  <FolderPlus className="h-3.5 w-3.5" />
                  Nova
                </Button>
              </CardHeader>
              <CardContent className="space-y-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId("all")}
                  className={cn(
                    "w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors text-left",
                    selectedCategoryId === "all"
                      ? "bg-primary text-primary-foreground"
                      : "hover:bg-muted text-foreground"
                  )}
                >
                  <span>Todas as categorias</span>
                  <span className="text-xs opacity-80 tabular-nums">{products.length}</span>
                </button>
                {categories.map((cat) => {
                  const count = products.filter((p) => p.categoryId === cat.id).length
                  const isActive = selectedCategoryId === cat.id
                  return (
                    <div
                      key={cat.id}
                      className={cn(
                        "group flex items-center justify-between rounded-lg px-2 py-1.5 text-sm transition-colors",
                        isActive ? "bg-primary text-primary-foreground" : "hover:bg-muted"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCategoryId(cat.id)}
                        className="flex flex-1 items-center gap-2 text-left min-w-0"
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0 border border-white/40"
                          style={{ backgroundColor: cat.color || "#006323" }}
                        />
                        <span className="truncate font-medium">{cat.name}</span>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-xs opacity-75 tabular-nums group-hover:hidden">{count}</span>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Editar categoria ${cat.name}`}
                          title={`Editar categoria ${cat.name}`}
                          className={cn(
                            "hidden group-hover:inline-flex h-6 w-6",
                            isActive ? "hover:bg-white/20 text-white" : ""
                          )}
                          onClick={() => openCategoryModal(cat)}
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Remover categoria ${cat.name}`}
                          title={`Remover categoria ${cat.name}`}
                          className={cn(
                            "hidden group-hover:inline-flex h-6 w-6",
                            isActive ? "hover:bg-white/20 text-white" : "text-destructive"
                          )}
                          onClick={() => setDeleteTarget({ type: "category", id: cat.id, name: cat.name })}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>

            {/* Tabela de Produtos */}
            <Card className="min-w-0">
              <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4">
                <div className="relative w-full sm:w-80">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Buscar produto, SKU ou código de barras..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9 h-9"
                  />
                </div>
                <Button onClick={() => openProductModal()} className="gap-2 h-9 shrink-0">
                  <Plus className="h-4 w-4" />
                  Novo Produto
                </Button>
              </CardHeader>
              <CardContent>
                <div className="rounded-lg border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead>Produto</TableHead>
                        <TableHead>Categoria</TableHead>
                        <TableHead className="text-right">Preço</TableHead>
                        <TableHead className="text-center">Disponível / 86</TableHead>
                        <TableHead className="w-[96px] text-right">Ações</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredProducts.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                            Nenhum produto encontrado.
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredProducts.map((product) => {
                          const cat = product.categoryId ? categoryMap.get(product.categoryId) : null
                          return (
                            <TableRow key={product.id} className={!product.isAvailable ? "opacity-65 bg-orange-50/40 dark:bg-orange-950/10" : ""}>
                              <TableCell>
                                <div className="space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5 font-medium">
                                    <span className="min-w-0 break-words">{product.name}</span>
                                    {product.isAlcoholic && (
                                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-300 text-amber-700 dark:border-amber-700/60 dark:text-amber-300 gap-0.5">
                                        <Wine className="h-2.5 w-2.5" /> +18
                                      </Badge>
                                    )}
                                    {!product.loyaltyEligible && (
                                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-muted-foreground">
                                        Sem pontos
                                      </Badge>
                                    )}
                                    {product.trackInventory && (
                                      <Badge
                                        variant="outline"
                                        className={cn(
                                          "text-[10px] px-1.5 py-0 tabular-nums",
                                          product.stockQuantityMillis <= 0
                                            ? "border-destructive/40 bg-destructive/10 text-destructive"
                                            : product.stockQuantityMillis <= product.minStockMillis
                                              ? "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
                                              : "border-primary/30 text-primary"
                                        )}
                                      >
                                        Est.: {formatStockValue(product.stockQuantityMillis, product.unit)}
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="text-xs text-muted-foreground tabular-nums">
                                    {product.unit}
                                    {product.sku ? ` · SKU: ${product.sku}` : ""}
                                    {product.barcode ? ` · EAN: ${product.barcode}` : ""}
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell>
                                {cat ? (
                                  <Badge variant="outline" className="font-normal">
                                    {cat.name}
                                  </Badge>
                                ) : (
                                  <span className="text-xs text-muted-foreground">Sem categoria</span>
                                )}
                              </TableCell>
                              <TableCell className="text-right font-semibold tabular-nums">
                                {formatCentsBRL(product.priceCents)}
                              </TableCell>
                              <TableCell className="text-center">
                                <div className="inline-flex items-center gap-2">
                                  <Switch
                                    checked={product.isAvailable}
                                    disabled={toggleAvailabilityMutation.isPending}
                                    onCheckedChange={(checked) =>
                                      toggleAvailabilityMutation.mutate({ id: product.id, isAvailable: checked })
                                    }
                                    aria-label={`Alternar disponibilidade de ${product.name}`}
                                  />
                                  <span
                                    className={cn(
                                      "text-xs font-semibold w-14 text-left",
                                      product.isAvailable ? "text-primary" : "text-accent"
                                    )}
                                  >
                                    {product.isAvailable ? "Ativo" : "Pausado"}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="inline-flex items-center gap-1">
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    aria-label={`Editar produto ${product.name}`}
                                    title={`Editar produto ${product.name}`}
                                    className="h-8 w-8"
                                    onClick={() => openProductModal(product)}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    aria-label={`Remover produto ${product.name}`}
                                    title={`Remover produto ${product.name}`}
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                    onClick={() => setDeleteTarget({ type: "product", id: product.id, name: product.name })}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          )
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Tab 2: Grupos de Complementos */}
        <TabsContent value="complementos" className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Crie grupos reutilizáveis (ex.: Ponto da carne, Adicionais, Molhos) e vincule aos produtos.
            </p>
            <Button onClick={() => openGroupModal()} className="gap-2">
              <Plus className="h-4 w-4" />
              Novo Grupo
            </Button>
          </div>

          {modifierGroups.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground">
                Nenhum grupo de complementos cadastrado ainda.
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {modifierGroups.map((group) => (
                <Card key={group.id}>
                  <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{group.name}</CardTitle>
                      <CardDescription className="text-xs mt-1 tabular-nums">
                        Mín. {group.minSelect} · Máx. {group.maxSelect}
                        {group.allowRepeat ? " · Permite repetir" : ""}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Editar grupo ${group.name}`}
                        title={`Editar grupo ${group.name}`}
                        className="h-8 w-8"
                        onClick={() => openGroupModal(group)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Remover grupo ${group.name}`}
                        title={`Remover grupo ${group.name}`}
                        className="h-8 w-8 text-destructive"
                        onClick={() => setDeleteTarget({ type: "group", id: group.id, name: group.name })}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-1.5">
                    {group.options.map((opt) => (
                      <div key={opt.id} className="flex items-center justify-between text-sm py-1 border-b border-border/50 last:border-0">
                        <span>{opt.name}</span>
                        <span className="font-medium text-primary tabular-nums">
                          {opt.priceDeltaCents > 0 ? `+ ${formatCentsBRL(opt.priceDeltaCents)}` : "Incluso"}
                        </span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 3: Pausa Rápida (Modo 86) */}
        <TabsContent value="modo86" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-lg">Pausa de Emergência (Modo 86)</CardTitle>
                <CardDescription>
                  Toque em qualquer item para pausar ou reativar imediatamente em todos os terminais PDV.
                </CardDescription>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Filtrar item..."
                  value={mode86Search}
                  onChange={(e) => setMode86Search(e.target.value)}
                  className="pl-9"
                />
              </div>
            </CardHeader>
            <CardContent>
              {mode86Products.length === 0 ? (
                <p className="py-10 text-center text-muted-foreground">Nenhum produto encontrado.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {mode86Products.map((product) => (
                    <button
                      key={product.id}
                      type="button"
                      disabled={toggleAvailabilityMutation.isPending}
                      onClick={() =>
                        toggleAvailabilityMutation.mutate({
                          id: product.id,
                          isAvailable: !product.isAvailable,
                        })
                      }
                      className={cn(
                        "flex flex-col justify-between rounded-xl border-2 p-4 text-left transition-all min-h-[104px] cursor-pointer active:scale-[0.98]",
                        product.isAvailable
                          ? "border-primary/25 bg-card hover:border-primary"
                          : "border-accent bg-orange-50 dark:bg-orange-950/30"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-heading font-bold text-sm leading-tight">{product.name}</span>
                        {product.isAvailable ? (
                          <CheckCircle2 className="h-5 w-5 text-primary shrink-0" />
                        ) : (
                          <Ban className="h-5 w-5 text-accent shrink-0" />
                        )}
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground tabular-nums">
                          {formatCentsBRL(product.priceCents)}
                        </span>
                        <Badge
                          className={
                            product.isAvailable
                              ? "bg-primary/15 text-primary hover:bg-primary/15"
                              : "bg-accent text-white hover:bg-accent"
                          }
                        >
                          {product.isAvailable ? "Disponível" : "ESGOTADO (86)"}
                        </Badge>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialog: Categoria */}
      <Dialog open={categoryDialogOpen} onOpenChange={setCategoryDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{editingCategory ? "Editar Categoria" : "Nova Categoria"}</DialogTitle>
            <DialogDescription>
              Organize seu cardápio e defina a praça KDS para onde os pedidos desta categoria serão enviados.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitCategory} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cat-name">Nome da Categoria</Label>
              <Input
                id="cat-name"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Ex: Burgers, Bebidas, Porções"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="cat-color">Cor</Label>
                <Input
                  id="cat-color"
                  type="color"
                  value={catColor}
                  onChange={(e) => setCatColor(e.target.value)}
                  className="h-10 p-1 cursor-pointer"
                />
              </div>
              <div className="space-y-2">
                <Label>Praça KDS</Label>
                <Select value={catStationId} onValueChange={setCatStationId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Nenhuma" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Nenhuma (Balcão)</SelectItem>
                    {stations.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCategoryDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saveCategoryMutation.isPending}>
                {saveCategoryMutation.isPending ? <Spinner className="h-4 w-4 mr-2" /> : null}
                Salvar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Produto */}
      <Dialog open={productDialogOpen} onOpenChange={setProductDialogOpen}>
        <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingProduct ? "Editar Produto" : "Novo Produto"}</DialogTitle>
            <DialogDescription>
              Preencha os dados principais de venda. Os dados fiscais ficam prontos para emissão futura de NFC-e.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitProduct} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="prod-name">Nome do Produto</Label>
                <Input
                  id="prod-name"
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder="Ex: Smash Duplo da Casa"
                />
              </div>

              <div className="space-y-2">
                <Label>Categoria</Label>
                <Select value={prodCategoryId} onValueChange={setProdCategoryId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem categoria</SelectItem>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Unidade</Label>
                <Select value={prodUnit} onValueChange={(v) => setProdUnit(v as PdvUnit)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="UN">UN (Unidade)</SelectItem>
                    <SelectItem value="KG">KG (Quilograma)</SelectItem>
                    <SelectItem value="G">G (Grama)</SelectItem>
                    <SelectItem value="L">L (Litro)</SelectItem>
                    <SelectItem value="ML">ML (Mililitro)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="prod-price">Preço de Venda (R$)</Label>
                <Input
                  id="prod-price"
                  value={prodPrice}
                  onChange={(e) => setProdPrice(e.target.value)}
                  placeholder="32,90"
                  className="tabular-nums"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="prod-cost">Custo (R$, opcional)</Label>
                <Input
                  id="prod-cost"
                  value={prodCost}
                  onChange={(e) => setProdCost(e.target.value)}
                  placeholder="12,50"
                  className="tabular-nums"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="prod-sku">SKU (opcional)</Label>
                <Input id="prod-sku" value={prodSku} onChange={(e) => setProdSku(e.target.value)} placeholder="BRG-001" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="prod-barcode">Código de Barras / EAN</Label>
                <Input
                  id="prod-barcode"
                  value={prodBarcode}
                  onChange={(e) => setProdBarcode(e.target.value)}
                  placeholder="7891234567890"
                  className="tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="prod-desc">Descrição (opcional)</Label>
              <Textarea
                id="prod-desc"
                rows={2}
                value={prodDescription}
                onChange={(e) => setProdDescription(e.target.value)}
                placeholder="Ingredientes ou observações curtas..."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border bg-muted/20 p-3">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={prodIsAvailable} onCheckedChange={(c) => setProdIsAvailable(c === true)} />
                <span>Disponível no PDV</span>
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={prodLoyaltyEligible} onCheckedChange={(c) => setProdLoyaltyEligible(c === true)} />
                <span>Gera fidelidade</span>
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={prodIsAlcoholic} onCheckedChange={(c) => setProdIsAlcoholic(c === true)} />
                <span>Bebida alcoólica</span>
              </label>
            </div>

            <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <Label htmlFor="prod-track-inventory" className="text-sm font-semibold">
                    Controlar estoque
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Baixa automática a cada venda e trava ao zerar o saldo.
                  </p>
                </div>
                <Switch
                  id="prod-track-inventory"
                  checked={prodTrackInventory}
                  onCheckedChange={setProdTrackInventory}
                />
              </div>
              {prodTrackInventory && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {!editingProduct ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="prod-initial-stock" className="text-xs">
                        Estoque inicial ({prodUnit})
                      </Label>
                      <Input
                        id="prod-initial-stock"
                        inputMode="decimal"
                        value={prodInitialStock}
                        onChange={(e) => setProdInitialStock(e.target.value)}
                        placeholder="10"
                        className="h-9 tabular-nums bg-background"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label className="text-xs">Estoque atual</Label>
                      <div className="flex h-9 items-center rounded-md border bg-muted px-3 text-sm font-bold tabular-nums">
                        {formatStockValue(editingProduct.stockQuantityMillis, editingProduct.unit)}
                      </div>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-min-stock" className="text-xs">
                      Estoque mínimo (alerta)
                    </Label>
                    <Input
                      id="prod-min-stock"
                      inputMode="decimal"
                      value={prodMinStock}
                      onChange={(e) => setProdMinStock(e.target.value)}
                      placeholder="2"
                      className="h-9 tabular-nums bg-background"
                    />
                  </div>
                  {editingProduct && (
                    <div className="sm:col-span-2 flex flex-wrap items-end gap-2 border-t pt-2.5">
                      <div className="w-28 space-y-1">
                        <Label htmlFor="prod-stock-adjust" className="text-xs">
                          Ajuste (+/-)
                        </Label>
                        <Input
                          id="prod-stock-adjust"
                          inputMode="decimal"
                          value={stockAdjustDelta}
                          onChange={(e) => setStockAdjustDelta(e.target.value)}
                          placeholder="+5 ou -2"
                          className="h-9 tabular-nums bg-background"
                        />
                      </div>
                      <div className="flex-1 min-w-[140px] space-y-1">
                        <Label className="text-xs">Motivo</Label>
                        <Select
                          value={stockAdjustReason}
                          onValueChange={(v) => setStockAdjustReason(v as "restock" | "waste" | "audit_adjust")}
                        >
                          <SelectTrigger className="h-9 bg-background">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="restock">Reposição</SelectItem>
                            <SelectItem value="waste">Perda / Quebra</SelectItem>
                            <SelectItem value="audit_adjust">Ajuste de inventário</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9"
                        disabled={adjustStockMutation.isPending}
                        onClick={() => {
                          const deltaMillis = parseStockMillis(stockAdjustDelta)
                          if (deltaMillis === null || deltaMillis === 0) {
                            toast.error("Informe um valor de ajuste diferente de zero (ex.: 5 ou -2).")
                            return
                          }
                          adjustStockMutation.mutate({
                            id: editingProduct.id,
                            deltaMillis,
                            reason: stockAdjustReason,
                          })
                        }}
                      >
                        Aplicar ajuste
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {modifierGroups.length > 0 && (
              <div className="space-y-2">
                <Label>Grupos de Complementos vinculados</Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border p-3">
                  {modifierGroups.map((g) => (
                    <label key={g.id} className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox
                        checked={prodModifierGroupIds.includes(g.id)}
                        onCheckedChange={() => toggleProductModifierGroup(g.id)}
                      />
                      <span>{g.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <Accordion type="single" collapsible className="border rounded-lg px-3">
              <AccordionItem value="fiscal" className="border-0">
                <AccordionTrigger className="text-sm font-semibold py-3 hover:no-underline">
                  Dados Fiscais (NCM / CFOP / CSOSN)
                </AccordionTrigger>
                <AccordionContent className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 pb-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-ncm" className="text-xs">NCM</Label>
                    <Input id="prod-ncm" value={prodNcm} onChange={(e) => setProdNcm(e.target.value)} placeholder="21069090" className="tabular-nums h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-cest" className="text-xs">CEST</Label>
                    <Input id="prod-cest" value={prodCest} onChange={(e) => setProdCest(e.target.value)} placeholder="Opcional" className="tabular-nums h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-cfop" className="text-xs">CFOP</Label>
                    <Input id="prod-cfop" value={prodCfop} onChange={(e) => setProdCfop(e.target.value)} placeholder="5102" className="tabular-nums h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-csosn" className="text-xs">CSOSN/CST</Label>
                    <Input id="prod-csosn" value={prodCsosn} onChange={(e) => setProdCsosn(e.target.value)} placeholder="102" className="tabular-nums h-9" />
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setProductDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saveProductMutation.isPending}>
                {saveProductMutation.isPending ? <Spinner className="h-4 w-4 mr-2" /> : null}
                Salvar Produto
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Grupo de Complementos */}
      <Dialog open={groupDialogOpen} onOpenChange={setGroupDialogOpen}>
        <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingGroup ? "Editar Grupo de Complementos" : "Novo Grupo de Complementos"}</DialogTitle>
            <DialogDescription>
              Defina as regras de seleção e os adicionais com acréscimo de preço.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitGroup} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="grp-name">Nome do Grupo</Label>
              <Input
                id="grp-name"
                value={grpName}
                onChange={(e) => setGrpName(e.target.value)}
                placeholder="Ex: Adicionais do Burger"
              />
            </div>

            <div className="grid grid-cols-3 gap-3 items-end">
              <div className="space-y-2">
                <Label htmlFor="grp-min">Mínimo</Label>
                <Input id="grp-min" type="number" min={0} value={grpMin} onChange={(e) => setGrpMin(e.target.value)} className="tabular-nums" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="grp-max">Máximo</Label>
                <Input id="grp-max" type="number" min={1} value={grpMax} onChange={(e) => setGrpMax(e.target.value)} className="tabular-nums" />
              </div>
              <label className="flex items-center gap-2 text-sm pb-2 cursor-pointer">
                <Checkbox checked={grpAllowRepeat} onCheckedChange={(c) => setGrpAllowRepeat(c === true)} />
                <span>Permitir repetir</span>
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Opções</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs gap-1"
                  onClick={() => setGrpOptions((prev) => [...prev, { name: "", price: "0,00" }])}
                >
                  <Plus className="h-3 w-3" /> Adicionar opção
                </Button>
              </div>
              <div className="space-y-2">
                {grpOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Input
                      placeholder="Nome da opção (ex: Bacon extra)"
                      value={opt.name}
                      onChange={(e) =>
                        setGrpOptions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                        )
                      }
                      className="flex-1"
                    />
                    <Input
                      placeholder="0,00"
                      value={opt.price}
                      onChange={(e) =>
                        setGrpOptions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, price: e.target.value } : item))
                        )
                      }
                      className="w-28 tabular-nums"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Remover opção ${opt.name || idx + 1}`}
                      title={`Remover opção ${opt.name || idx + 1}`}
                      className="text-destructive shrink-0"
                      disabled={grpOptions.length === 1}
                      onClick={() => setGrpOptions((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setGroupDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saveGroupMutation.isPending}>
                {saveGroupMutation.isPending ? <Spinner className="h-4 w-4 mr-2" /> : null}
                Salvar Grupo
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* AlertDialog: Confirmar exclusão */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover <strong className="text-foreground">{deleteTarget?.name}</strong>? Essa ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTarget && deleteMutation.mutate({ type: deleteTarget.type, id: deleteTarget.id })}
            >
              Sim, remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
