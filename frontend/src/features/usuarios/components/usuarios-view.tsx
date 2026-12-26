"use client"

import { useState } from "react"
import { useAuth } from "@/lib/auth/auth-context"
import { useUsuarios } from "../hooks/use-usuarios"
import { Usuario } from "../usuarios.api"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Plus, Search, MoreHorizontal, Check, X, ShieldAlert, ShieldCheck, User, KeyRound, ChefHat, UtensilsCrossed, Briefcase, Trash2 } from "lucide-react"
import { Spinner } from "@/components/ui/spinner"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { format } from "date-fns"
import { ptBR } from "date-fns/locale"
import { Badge } from "@/components/ui/badge"
import { UsuarioModal } from "./usuario-modal"
import { UsuarioPinPermissionsModal } from "./usuario-pin-permissions-modal"
import { Card } from "@/components/ui/card"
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

export function UsuariosView() {
  const { user } = useAuth()
  const { query, alterarStatus, excluir } = useUsuarios()
  const { data: usuarios, isLoading } = query
  const [search, setSearch] = useState("")
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [selectedUsuario, setSelectedUsuario] = useState<Usuario | null>(null)
  const [pinUsuario, setPinUsuario] = useState<Usuario | null>(null)
  const [deleteUsuario, setDeleteUsuario] = useState<Usuario | null>(null)

  const activeOperatorsCount = user?.usage?.operators || 0
  const maxOperators = user?.usage?.max_operators || 10
  const isAtLimit = activeOperatorsCount >= maxOperators

  const filteredUsuarios = usuarios?.filter((u) => {
    const term = search.toLowerCase()
    return (
      u.name.toLowerCase().includes(term) ||
      (u.email && u.email.toLowerCase().includes(term))
    )
  })

  const openModalForCreate = () => {
    setSelectedUsuario(null)
    setIsModalOpen(true)
  }

  const openModalForEdit = (usuario: Usuario) => {
    setSelectedUsuario(usuario)
    setIsModalOpen(true)
  }

  const toggleStatus = (usuario: Usuario) => {
    if (!usuario.isActive && isAtLimit) {
      toast.error(`Limite de operadores excedido. Seu plano atual permite no máximo ${maxOperators} operadores. Remova ou desative outro operador antes de reativar este, ou faça um upgrade no seu plano.`)
      return
    }
    alterarStatus.mutate({ id: usuario.id, isActive: !usuario.isActive })
  }
  
  // Identificar o proprietário do tenant (dono da conta)
  // O dono é a pessoa cujo auth.user_id é igual ao tenant_id
  const checkIsOwner = (usuario: Usuario) => {
    return usuario.userId === usuario.tenantId
  }

  // Ordenar para que fiquem na ordem alfabética (filtrando o owner)
  const owner = filteredUsuarios?.find(checkIsOwner);
  const sortedUsuarios = [...(filteredUsuarios || [])]
    .filter(u => !checkIsOwner(u))
    .sort((a, b) => a.name.localeCompare(b.name));

  const roleConfig: Record<Usuario["role"], { label: string; color: string; icon: typeof ShieldAlert }> = {
    admin: { label: "Admin", color: "bg-purple-100 text-purple-700 border-purple-200", icon: ShieldAlert },
    gerente: { label: "Gerente", color: "bg-amber-100 text-amber-800 border-amber-200", icon: Briefcase },
    operador: { label: "Operador", color: "bg-blue-100 text-blue-700 border-blue-200", icon: ShieldCheck },
    garcom: { label: "Garçom", color: "bg-orange-100 text-orange-800 border-orange-200", icon: UtensilsCrossed },
    cozinha: { label: "Cozinha", color: "bg-rose-100 text-rose-800 border-rose-200", icon: ChefHat },
    novato: { label: "Novato", color: "bg-emerald-100 text-emerald-700 border-emerald-200", icon: User },
  }

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner className="w-8 h-8 text-primary" />
      </div>
    )
  }

  return (
    <Card className="p-4 md:p-6 shadow-sm border-border/40">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome ou e-mail..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9"
          />
        </div>
        <Button 
          onClick={() => {
            if (isAtLimit) {
              toast.error(`Limite atingido! Seu plano atual permite até ${maxOperators} operadores. Faça o upgrade para adicionar mais.`)
              return
            }
            openModalForCreate()
          }} 
          className="h-9 shadow-md transition-all hover:scale-105"
          variant={isAtLimit ? "secondary" : "default"}
        >
          {isAtLimit ? (
            <ShieldAlert className="mr-2 h-4 w-4 text-amber-500" />
          ) : (
            <Plus className="mr-2 h-4 w-4" />
          )}
          {isAtLimit ? "Limite Atingido" : "Novo Usuário"}
        </Button>
      </div>

      {owner && (
        <Card className="mb-6 p-4 sm:p-5 bg-primary/5 border-primary/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xl shadow-sm border border-primary/10">
              {owner.name.charAt(0).toUpperCase()}
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-base sm:text-lg text-foreground">{owner.name}</h3>
                <Badge variant="secondary" className="bg-primary/20 text-primary uppercase text-[10px] sm:text-xs tracking-wider">
                  Conta Principal
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground font-medium">{owner.email || "Sem e-mail cadastrado"}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setPinUsuario(owner)} className="gap-1.5">
              <KeyRound className="h-3.5 w-3.5" />
              PIN &amp; Desconto
            </Button>
            <Badge variant="outline" className={`gap-1.5 px-2.5 py-1 text-xs ${roleConfig[owner.role].color}`}>
              {(() => { const RoleIcon = roleConfig[owner.role].icon; return <RoleIcon className="w-3.5 h-3.5" />; })()}
              {roleConfig[owner.role].label}
            </Badge>
          </div>
        </Card>
      )}

      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead>Nome</TableHead>
              <TableHead>E-mail</TableHead>
              <TableHead>Perfil</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Criado em</TableHead>
              <TableHead className="w-[80px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedUsuarios.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  Nenhum usuário encontrado.
                </TableCell>
              </TableRow>
            ) : (
              sortedUsuarios.map((usuario) => {
                const RoleIcon = roleConfig[usuario.role].icon
                return (
                  <TableRow key={usuario.id} className="group hover:bg-muted/30 transition-colors">
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        {usuario.name}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{usuario.email || "Sem e-mail"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={`gap-1 ${roleConfig[usuario.role].color}`}>
                        <RoleIcon className="w-3 h-3" />
                        {roleConfig[usuario.role].label}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {usuario.status === "pending" ? (
                        <span className="flex items-center gap-1.5 text-amber-500 text-sm font-medium">
                          <span className="animate-pulse h-2 w-2 rounded-full bg-amber-500" /> Pendente
                        </span>
                      ) : usuario.isActive ? (
                        <span className="flex items-center gap-1.5 text-emerald-600 text-sm font-medium">
                          <Check className="w-4 h-4" /> Ativo
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-muted-foreground text-sm font-medium">
                          <X className="w-4 h-4" /> Inativo
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {format(new Date(usuario.createdAt), "dd MMM, yyyy", { locale: ptBR })}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity">
                            <span className="sr-only">Abrir menu</span>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-[180px]">
                          <DropdownMenuLabel>Ações</DropdownMenuLabel>
                          {usuario.status !== "pending" && (
                            <>
                              <DropdownMenuItem onClick={() => openModalForEdit(usuario)}>
                                Editar permissões
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setPinUsuario(usuario)}>
                                <KeyRound className="mr-2 h-4 w-4" />
                                PIN e Desconto
                              </DropdownMenuItem>
                            </>
                          )}
                          <DropdownMenuSeparator />
                          {usuario.status !== "pending" && (
                            <>
                              <DropdownMenuItem 
                                onClick={() => toggleStatus(usuario)}
                                className={usuario.isActive ? "text-amber-600 focus:text-amber-600 focus:bg-amber-100/50" : "text-emerald-600 focus:text-emerald-600 focus:bg-emerald-100/50"}
                              >
                                {usuario.isActive ? "Desativar acesso" : "Reativar acesso"}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                            </>
                          )}
                          <DropdownMenuItem 
                            onClick={() => setDeleteUsuario(usuario)}
                            className="text-destructive focus:text-destructive focus:bg-destructive/10"
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            {usuario.status === "pending" ? "Revogar convite" : "Excluir funcionário"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      <UsuarioModal
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        usuario={selectedUsuario}
      />

      <UsuarioPinPermissionsModal
        open={!!pinUsuario}
        onOpenChange={(open) => !open && setPinUsuario(null)}
        usuario={pinUsuario}
      />

      <AlertDialog open={!!deleteUsuario} onOpenChange={(open) => !open && setDeleteUsuario(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteUsuario?.status === "pending" ? "Revogar convite" : "Excluir funcionário"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteUsuario?.status === "pending" ? (
                <>
                  Tem certeza que deseja revogar o convite enviado para <strong>{deleteUsuario?.email}</strong>? 
                  <br/><br/>
                  O token de convite será invalidado e ele não poderá mais concluir o cadastro com este convite.
                </>
              ) : (
                <>
                  Tem certeza que deseja excluir o acesso de <strong>{deleteUsuario?.name}</strong> ({deleteUsuario?.email})? 
                  <br/><br/>
                  O histórico de ações deste funcionário será mantido para auditoria, mas ele não poderá mais acessar o sistema.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction 
              onClick={() => {
                if (deleteUsuario) {
                  excluir.mutate(deleteUsuario.id);
                  setDeleteUsuario(null);
                }
              }}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
            >
              {deleteUsuario?.status === "pending" ? "Sim, revogar convite" : "Sim, excluir funcionário"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </Card>
  )
}
