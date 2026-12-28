"use client"

import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ChefHat,
  FolderPlus,
  LayoutGrid,
  MonitorSmartphone,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"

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
import { useAuth } from "@/lib/auth/auth-context"
import { pdvApi } from "../pdv.api"
import { PdvDisabledCard } from "./pdv-disabled-card"
import type {
  PdvDiningArea,
  PdvDiningTable,
  PdvKdsStation,
  PdvTableStatus,
  PdvTerminal,
  PdvTerminalType,
} from "../pdv.types"

const AREAS_KEY = ["pdv", "areas"]
const TABLES_KEY = ["pdv", "tables"]
const STATIONS_KEY = ["pdv", "kds-stations"]
const TERMINALS_KEY = ["pdv", "terminals"]

const TABLE_STATUS_META: Record<PdvTableStatus, { label: string; className: string }> = {
  free: { label: "Livre", className: "bg-primary/10 text-primary border-primary/25" },
  occupied: { label: "Ocupada", className: "bg-accent/15 text-accent border-accent/30" },
  bill_requested: { label: "Conta pedida", className: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700/50" },
  reserved: { label: "Reservada", className: "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-700/50" },
  blocked: { label: "Bloqueada", className: "bg-muted text-muted-foreground border-border" },
}

const TERMINAL_TYPE_LABELS: Record<PdvTerminalType, string> = {
  counter: "Caixa / Balcão",
  waiter_mobile: "Garçom Mobile",
  kds_screen: "Tela KDS",
  totem: "Totem Autoatendimento",
}

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export function MesasAdminView() {
  const { user } = useAuth()
  const pdvEnabled = user?.pdv_enabled === true
  const queryClient = useQueryClient()

  // Areas modal
  const [areaDialogOpen, setAreaDialogOpen] = useState(false)
  const [editingArea, setEditingArea] = useState<PdvDiningArea | null>(null)
  const [areaName, setAreaName] = useState("")

  // Tables modal
  const [tableDialogOpen, setTableDialogOpen] = useState(false)
  const [editingTable, setEditingTable] = useState<PdvDiningTable | null>(null)
  const [tblCode, setTblCode] = useState("")
  const [tblLabel, setTblLabel] = useState("")
  const [tblAreaId, setTblAreaId] = useState("none")
  const [tblCapacity, setTblCapacity] = useState("4")
  const [tblStatus, setTblStatus] = useState<"free" | "reserved" | "blocked">("free")

  // KDS Station modal
  const [stationDialogOpen, setStationDialogOpen] = useState(false)
  const [editingStation, setEditingStation] = useState<PdvKdsStation | null>(null)
  const [stnName, setStnName] = useState("")
  const [stnSlug, setStnSlug] = useState("")
  const [stnTargetMin, setStnTargetMin] = useState("15")
  const [stnAlertMin, setStnAlertMin] = useState("25")

  // Terminal modal
  const [terminalDialogOpen, setTerminalDialogOpen] = useState(false)
  const [editingTerminal, setEditingTerminal] = useState<PdvTerminal | null>(null)
  const [trmCode, setTrmCode] = useState("")
  const [trmName, setTrmName] = useState("")
  const [trmType, setTrmType] = useState<PdvTerminalType>("counter")
  const [trmActive, setTrmActive] = useState(true)

  const [deleteTarget, setDeleteTarget] = useState<{
    type: "area" | "table" | "station"
    id: string
    name: string
  } | null>(null)

  const areasQuery = useQuery({ queryKey: AREAS_KEY, queryFn: () => pdvApi.listAreas(), enabled: pdvEnabled })
  const tablesQuery = useQuery({ queryKey: TABLES_KEY, queryFn: () => pdvApi.listTables(), enabled: pdvEnabled })
  const stationsQuery = useQuery({ queryKey: STATIONS_KEY, queryFn: () => pdvApi.listKdsStations(), enabled: pdvEnabled })
  const terminalsQuery = useQuery({ queryKey: TERMINALS_KEY, queryFn: () => pdvApi.listTerminals(), enabled: pdvEnabled })

  const areas = useMemo(() => areasQuery.data ?? [], [areasQuery.data])
  const tables = tablesQuery.data ?? []
  const stations = stationsQuery.data ?? []
  const terminals = terminalsQuery.data ?? []

  const areaMap = useMemo(() => {
    const map = new Map<string, PdvDiningArea>()
    for (const a of areas) map.set(a.id, a)
    return map
  }, [areas])

  const saveAreaMutation = useMutation({
    mutationFn: (payload: { id?: string; name: string }) =>
      payload.id
        ? pdvApi.updateArea(payload.id, { name: payload.name })
        : pdvApi.createArea({ name: payload.name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: AREAS_KEY })
      setAreaDialogOpen(false)
      toast.success(editingArea ? "Salão atualizado." : "Salão criado.")
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao salvar salão."),
  })

  const saveTableMutation = useMutation({
    mutationFn: (payload: {
      id?: string
      data: {
        code: string
        label?: string | null
        areaId?: string | null
        capacity: number
        status?: "free" | "reserved" | "blocked"
      }
    }) => (payload.id ? pdvApi.updateTable(payload.id, payload.data) : pdvApi.createTable(payload.data)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TABLES_KEY })
      setTableDialogOpen(false)
      toast.success(editingTable ? "Mesa atualizada." : "Mesa criada.")
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao salvar mesa."),
  })

  const saveStationMutation = useMutation({
    mutationFn: (payload: {
      id?: string
      data: { name: string; slug: string; targetPrepSeconds: number; alertPrepSeconds: number }
    }) =>
      payload.id
        ? pdvApi.updateKdsStation(payload.id, payload.data)
        : pdvApi.createKdsStation(payload.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: STATIONS_KEY })
      setStationDialogOpen(false)
      toast.success(editingStation ? "Praça KDS atualizada." : "Praça KDS criada.")
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao salvar praça KDS."),
  })

  const saveTerminalMutation = useMutation({
    mutationFn: (payload: {
      id?: string
      data: { code: string; name: string; terminalType: PdvTerminalType; isActive: boolean }
    }) =>
      payload.id
        ? pdvApi.updateTerminal(payload.id, payload.data)
        : pdvApi.createTerminal(payload.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TERMINALS_KEY })
      setTerminalDialogOpen(false)
      toast.success(editingTerminal ? "Terminal atualizado." : "Terminal criado.")
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao salvar terminal."),
  })

  const deleteMutation = useMutation({
    mutationFn: async (target: { type: "area" | "table" | "station"; id: string }) => {
      if (target.type === "area") return pdvApi.deleteArea(target.id)
      if (target.type === "table") return pdvApi.deleteTable(target.id)
      return pdvApi.deleteKdsStation(target.id)
    },
    onSuccess: (_, target) => {
      if (target.type === "area") queryClient.invalidateQueries({ queryKey: AREAS_KEY })
      if (target.type === "table") queryClient.invalidateQueries({ queryKey: TABLES_KEY })
      if (target.type === "station") queryClient.invalidateQueries({ queryKey: STATIONS_KEY })
      setDeleteTarget(null)
      toast.success("Registro removido.")
    },
    onError: (err: Error) => toast.error(err.message || "Erro ao remover registro."),
  })

  const isLoading =
    !user || areasQuery.isLoading || tablesQuery.isLoading || stationsQuery.isLoading || terminalsQuery.isLoading

  if (user && !pdvEnabled) {
    return <PdvDisabledCard tenantName={user.tenant_name} />
  }

  if (areasQuery.isError || tablesQuery.isError || stationsQuery.isError || terminalsQuery.isError) {
    return (
      <Card className="p-8 text-center space-y-3">
        <p className="text-sm text-destructive font-medium">Não foi possível carregar mesas, estações e terminais.</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            areasQuery.refetch()
            tablesQuery.refetch()
            stationsQuery.refetch()
            terminalsQuery.refetch()
          }}
        >
          Tentar novamente
        </Button>
      </Card>
    )
  }

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner className="h-8 w-8 text-primary" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Tabs defaultValue="mesas" className="space-y-6">
        <TabsList className="bg-muted/60 p-1">
          <TabsTrigger value="mesas" className="gap-2 data-[state=active]:bg-background">
            <LayoutGrid className="h-4 w-4" />
            Salões &amp; Mesas
          </TabsTrigger>
          <TabsTrigger value="kds" className="gap-2 data-[state=active]:bg-background">
            <ChefHat className="h-4 w-4" />
            Praças KDS
          </TabsTrigger>
          <TabsTrigger value="terminais" className="gap-2 data-[state=active]:bg-background">
            <MonitorSmartphone className="h-4 w-4" />
            Terminais de Caixa
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Salões & Mesas */}
        <TabsContent value="mesas" className="space-y-5">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <div>
                <CardTitle className="text-base">Salões / Ambientes</CardTitle>
                <CardDescription>Ex.: Salão Principal, Varanda, Deck Externo</CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => {
                  setEditingArea(null)
                  setAreaName("")
                  setAreaDialogOpen(true)
                }}
              >
                <FolderPlus className="h-4 w-4" />
                Novo Salão
              </Button>
            </CardHeader>
            <CardContent>
              {areas.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum salão cadastrado ainda.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {areas.map((area) => (
                    <div
                      key={area.id}
                      className="flex items-center gap-2 rounded-full border bg-muted/30 pl-3.5 pr-1.5 py-1 text-sm"
                    >
                      <span className="font-medium">{area.name}</span>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Editar salão ${area.name}`}
                        title={`Editar salão ${area.name}`}
                        className="h-6 w-6 rounded-full"
                        onClick={() => {
                          setEditingArea(area)
                          setAreaName(area.name)
                          setAreaDialogOpen(true)
                        }}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Remover salão ${area.name}`}
                        title={`Remover salão ${area.name}`}
                        className="h-6 w-6 rounded-full text-destructive"
                        onClick={() => setDeleteTarget({ type: "area", id: area.id, name: area.name })}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <div>
                <CardTitle className="text-base">Mesas</CardTitle>
                <CardDescription className="tabular-nums">{tables.length} mesa(s) cadastrada(s)</CardDescription>
              </div>
              <Button
                className="gap-2"
                onClick={() => {
                  setEditingTable(null)
                  setTblCode("")
                  setTblLabel("")
                  setTblAreaId(areas[0]?.id ?? "none")
                  setTblCapacity("4")
                  setTblStatus("free")
                  setTableDialogOpen(true)
                }}
              >
                <Plus className="h-4 w-4" />
                Nova Mesa
              </Button>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      <TableHead>Código</TableHead>
                      <TableHead>Rótulo</TableHead>
                      <TableHead>Salão</TableHead>
                      <TableHead className="text-center">Lugares</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="w-[96px] text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tables.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                          Nenhuma mesa cadastrada.
                        </TableCell>
                      </TableRow>
                    ) : (
                      tables.map((t) => {
                        const meta = TABLE_STATUS_META[t.status] ?? TABLE_STATUS_META.free
                        const area = t.areaId ? areaMap.get(t.areaId) : null
                        return (
                          <TableRow key={t.id}>
                            <TableCell className="font-bold tabular-nums">{t.code}</TableCell>
                            <TableCell>{t.label || "—"}</TableCell>
                            <TableCell>{area?.name || "Sem salão"}</TableCell>
                            <TableCell className="text-center tabular-nums">{t.capacity}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className={meta.className}>
                                {meta.label}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="inline-flex gap-1">
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  aria-label={`Editar mesa ${t.code}`}
                                  title={`Editar mesa ${t.code}`}
                                  className="h-8 w-8"
                                  onClick={() => {
                                    setEditingTable(t)
                                    setTblCode(t.code)
                                    setTblLabel(t.label ?? "")
                                    setTblAreaId(t.areaId ?? "none")
                                    setTblCapacity(String(t.capacity))
                                    setTblStatus(
                                      t.status === "reserved" || t.status === "blocked" ? t.status : "free"
                                    )
                                    setTableDialogOpen(true)
                                  }}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  aria-label={`Remover mesa ${t.code}`}
                                  title={`Remover mesa ${t.code}`}
                                  className="h-8 w-8 text-destructive"
                                  onClick={() => setDeleteTarget({ type: "table", id: t.id, name: `Mesa ${t.code}` })}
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
        </TabsContent>

        {/* Tab 2: Praças KDS */}
        <TabsContent value="kds" className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Defina as estações de preparo (ex.: Cozinha Quente, Chapa, Bar) e os tempos de SLA do KDS.
            </p>
            <Button
              className="gap-2"
              onClick={() => {
                setEditingStation(null)
                setStnName("")
                setStnSlug("")
                setStnTargetMin("15")
                setStnAlertMin("25")
                setStationDialogOpen(true)
              }}
            >
              <Plus className="h-4 w-4" />
              Nova Praça KDS
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {stations.length === 0 ? (
              <Card className="md:col-span-2 lg:col-span-3">
                <CardContent className="py-12 text-center text-muted-foreground">
                  Nenhuma praça KDS cadastrada.
                </CardContent>
              </Card>
            ) : (
              stations.map((s) => (
                <Card key={s.id}>
                  <CardHeader className="flex flex-row items-start justify-between pb-3">
                    <div>
                      <CardTitle className="text-base">{s.name}</CardTitle>
                      <CardDescription className="text-xs font-mono mt-0.5">{s.slug}</CardDescription>
                    </div>
                    <div className="flex gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Editar praça ${s.name}`}
                        title={`Editar praça ${s.name}`}
                        className="h-8 w-8"
                        onClick={() => {
                          setEditingStation(s)
                          setStnName(s.name)
                          setStnSlug(s.slug)
                          setStnTargetMin(String(Math.round(s.targetPrepSeconds / 60)))
                          setStnAlertMin(String(Math.round(s.alertPrepSeconds / 60)))
                          setStationDialogOpen(true)
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Remover praça ${s.name}`}
                        title={`Remover praça ${s.name}`}
                        className="h-8 w-8 text-destructive"
                        onClick={() => setDeleteTarget({ type: "station", id: s.id, name: s.name })}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground tabular-nums">
                      Meta: <strong className="text-primary">{Math.round(s.targetPrepSeconds / 60)} min</strong> · Alerta:{" "}
                      <strong className="text-accent">{Math.round(s.alertPrepSeconds / 60)} min</strong>
                    </span>
                    <Badge variant="outline" className={s.isActive ? "text-primary border-primary/30" : ""}>
                      {s.isActive ? "Ativa" : "Inativa"}
                    </Badge>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </TabsContent>

        {/* Tab 3: Terminais de Caixa */}
        <TabsContent value="terminais" className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Cadastre os terminais físicos que abrem turnos de caixa, atendem mesas ou exibem o KDS.
            </p>
            <Button
              className="gap-2"
              onClick={() => {
                setEditingTerminal(null)
                setTrmCode("")
                setTrmName("")
                setTrmType("counter")
                setTrmActive(true)
                setTerminalDialogOpen(true)
              }}
            >
              <Plus className="h-4 w-4" />
              Novo Terminal
            </Button>
          </div>

          <Card>
            <CardContent className="pt-6">
              <div className="rounded-lg border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      <TableHead>Código</TableHead>
                      <TableHead>Nome</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="w-[72px] text-right">Editar</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {terminals.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                          Nenhum terminal cadastrado.
                        </TableCell>
                      </TableRow>
                    ) : (
                      terminals.map((trm) => (
                        <TableRow key={trm.id}>
                          <TableCell className="font-mono font-semibold">{trm.code}</TableCell>
                          <TableCell className="font-medium">{trm.name}</TableCell>
                          <TableCell>{TERMINAL_TYPE_LABELS[trm.terminalType] ?? trm.terminalType}</TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className={
                                trm.isActive
                                  ? "bg-primary/10 text-primary border-primary/25"
                                  : "bg-muted text-muted-foreground"
                              }
                            >
                              {trm.isActive ? "Ativo" : "Inativo"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Editar terminal ${trm.name}`}
                              title={`Editar terminal ${trm.name}`}
                              className="h-8 w-8"
                              onClick={() => {
                                setEditingTerminal(trm)
                                setTrmCode(trm.code)
                                setTrmName(trm.name)
                                setTrmType(trm.terminalType)
                                setTrmActive(trm.isActive)
                                setTerminalDialogOpen(true)
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialog: Salão */}
      <Dialog open={areaDialogOpen} onOpenChange={setAreaDialogOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>{editingArea ? "Editar Salão" : "Novo Salão"}</DialogTitle>
            <DialogDescription>Agrupe mesas por ambiente para facilitar a operação do garçom.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!areaName.trim()) {
                toast.error("Informe o nome do salão.")
                return
              }
              saveAreaMutation.mutate({ id: editingArea?.id, name: areaName.trim() })
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="area-name">Nome</Label>
              <Input id="area-name" value={areaName} onChange={(e) => setAreaName(e.target.value)} placeholder="Ex: Salão Principal" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAreaDialogOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saveAreaMutation.isPending}>Salvar</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Mesa */}
      <Dialog open={tableDialogOpen} onOpenChange={setTableDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{editingTable ? "Editar Mesa" : "Nova Mesa"}</DialogTitle>
            <DialogDescription>Informe código identificador, salão e capacidade de lugares.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!tblCode.trim()) {
                toast.error("Informe o código da mesa.")
                return
              }
              const isTableInUse =
                editingTable?.status === "occupied" || editingTable?.status === "bill_requested"
              saveTableMutation.mutate({
                id: editingTable?.id,
                data: {
                  code: tblCode.trim(),
                  label: tblLabel.trim() || null,
                  areaId: tblAreaId === "none" ? null : tblAreaId,
                  capacity: Math.max(1, Number(tblCapacity) || 4),
                  ...(isTableInUse ? {} : { status: tblStatus }),
                },
              })
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="tbl-code">Código</Label>
                <Input id="tbl-code" value={tblCode} onChange={(e) => setTblCode(e.target.value)} placeholder="01" className="tabular-nums" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="tbl-cap">Lugares</Label>
                <Input id="tbl-cap" type="number" min={1} value={tblCapacity} onChange={(e) => setTblCapacity(e.target.value)} className="tabular-nums" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="tbl-label">Rótulo (opcional)</Label>
              <Input id="tbl-label" value={tblLabel} onChange={(e) => setTblLabel(e.target.value)} placeholder="Ex: Janela / VIP" />
            </div>
            <div className="space-y-2">
              <Label>Salão</Label>
              <Select value={tblAreaId} onValueChange={setTblAreaId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem salão</SelectItem>
                  {areas.map((a) => (
                    <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Status da mesa</Label>
              <Select
                value={tblStatus}
                onValueChange={(v) => setTblStatus(v as "free" | "reserved" | "blocked")}
                disabled={
                  editingTable?.status === "occupied" || editingTable?.status === "bill_requested"
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="free">Livre</SelectItem>
                  <SelectItem value="reserved">Reservada</SelectItem>
                  <SelectItem value="blocked">Bloqueada / Manutenção</SelectItem>
                </SelectContent>
              </Select>
              {(editingTable?.status === "occupied" || editingTable?.status === "bill_requested") && (
                <p className="text-xs text-muted-foreground">
                  Não é possível alterar o status enquanto houver pedido aberto nesta mesa.
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTableDialogOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saveTableMutation.isPending}>Salvar</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Praça KDS */}
      <Dialog open={stationDialogOpen} onOpenChange={setStationDialogOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>{editingStation ? "Editar Praça KDS" : "Nova Praça KDS"}</DialogTitle>
            <DialogDescription>Configure os tempos de preparo para cores verde/âmbar/vermelho no monitor da cozinha.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!stnName.trim()) {
                toast.error("Informe o nome da praça.")
                return
              }
              const rawSlug = stnSlug.trim() || slugify(stnName)
              const slug = rawSlug || `estacao-${Date.now().toString(36)}`
              const targetMin = Number(stnTargetMin)
              const alertMin = Number(stnAlertMin)
              if (!Number.isFinite(targetMin) || targetMin < 1 || targetMin > 240) {
                toast.error("A meta de preparo deve estar entre 1 e 240 minutos.")
                return
              }
              if (!Number.isFinite(alertMin) || alertMin < 1 || alertMin > 240) {
                toast.error("O tempo de alerta deve estar entre 1 e 240 minutos.")
                return
              }
              if (alertMin < targetMin) {
                toast.error("O tempo de alerta deve ser maior ou igual à meta de preparo.")
                return
              }
              saveStationMutation.mutate({
                id: editingStation?.id,
                data: {
                  name: stnName.trim(),
                  slug,
                  targetPrepSeconds: Math.round(targetMin * 60),
                  alertPrepSeconds: Math.round(alertMin * 60),
                },
              })
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="stn-name">Nome da Praça</Label>
              <Input
                id="stn-name"
                value={stnName}
                onChange={(e) => {
                  setStnName(e.target.value)
                  if (!editingStation) setStnSlug(slugify(e.target.value))
                }}
                placeholder="Ex: Cozinha Quente"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="stn-slug">Identificador (slug)</Label>
              <Input id="stn-slug" value={stnSlug} onChange={(e) => setStnSlug(slugify(e.target.value))} placeholder="cozinha-quente" className="font-mono" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="stn-target">Meta (minutos)</Label>
                <Input id="stn-target" type="number" min={1} max={240} value={stnTargetMin} onChange={(e) => setStnTargetMin(e.target.value)} className="tabular-nums" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="stn-alert">Alerta (minutos)</Label>
                <Input id="stn-alert" type="number" min={1} max={240} value={stnAlertMin} onChange={(e) => setStnAlertMin(e.target.value)} className="tabular-nums" />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setStationDialogOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saveStationMutation.isPending}>Salvar</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Terminal */}
      <Dialog open={terminalDialogOpen} onOpenChange={setTerminalDialogOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>{editingTerminal ? "Editar Terminal" : "Novo Terminal"}</DialogTitle>
            <DialogDescription>Identifique cada caixa ou dispositivo conectado à operação.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!trmCode.trim() || !trmName.trim()) {
                toast.error("Informe código e nome do terminal.")
                return
              }
              saveTerminalMutation.mutate({
                id: editingTerminal?.id,
                data: {
                  code: trmCode.trim().toUpperCase(),
                  name: trmName.trim(),
                  terminalType: trmType,
                  isActive: trmActive,
                },
              })
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="trm-code">Código</Label>
                <Input id="trm-code" value={trmCode} onChange={(e) => setTrmCode(e.target.value)} placeholder="CX-01" className="font-mono uppercase" />
              </div>
              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select value={trmType} onValueChange={(v) => setTrmType(v as PdvTerminalType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="counter">Caixa / Balcão</SelectItem>
                    <SelectItem value="waiter_mobile">Garçom Mobile</SelectItem>
                    <SelectItem value="kds_screen">Tela KDS</SelectItem>
                    <SelectItem value="totem">Totem</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="trm-name">Nome do Terminal</Label>
              <Input id="trm-name" value={trmName} onChange={(e) => setTrmName(e.target.value)} placeholder="Caixa Principal - Frente" />
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <span className="text-sm font-medium">Terminal ativo</span>
              <Switch checked={trmActive} onCheckedChange={setTrmActive} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTerminalDialogOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saveTerminalMutation.isPending}>Salvar</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* AlertDialog: Exclusão */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover <strong className="text-foreground">{deleteTarget?.name}</strong>?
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
