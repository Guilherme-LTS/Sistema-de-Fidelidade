import { useEffect } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useUsuarios } from "../hooks/use-usuarios"
import { Usuario, type TeamRole } from "../usuarios.api"
import { AlertCircle } from "lucide-react"

const formSchema = z.object({
  name: z.string().trim().min(2, "Nome deve ter pelo menos 2 caracteres").optional().or(z.literal("")),
  email: z.string()
    .email("E-mail com formato inválido")
    .refine((e) => !e.endsWith("."), "O e-mail não pode terminar com ponto")
    .refine(
      (e) => !e.endsWith("@gmail") && !e.endsWith("@hotmail") && !e.endsWith("@yahoo") && !e.endsWith("@outlook"),
      "Domínio incompleto (ex: está faltando .com ou .com.br)"
    )
    .optional().or(z.literal("")),
  role: z.enum(["admin", "gerente", "operador", "garcom", "cozinha", "novato"]),
})

type FormValues = z.infer<typeof formSchema>

interface UsuarioModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  usuario?: Usuario | null
}

export function UsuarioModal({ open, onOpenChange, usuario }: UsuarioModalProps) {
  const isEditing = !!usuario
  const { criar, atualizar } = useUsuarios()

  const {
    register,
    handleSubmit,
    formState: { errors, isValid },
    reset,
    setValue,
    setError,
    watch,
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    mode: "onChange",
    defaultValues: {
      name: "",
      email: "",
      role: "operador",
    },
  })

  useEffect(() => {
    if (open) {
      if (usuario) {
        reset({
          name: usuario.name,
          email: usuario.email || "",
          role: usuario.role,
        })
      } else {
        reset({
          name: "",
          email: "",
          role: "operador",
        })
      }
    }
  }, [open, usuario, reset])

  const onSubmit = async (data: FormValues) => {
    if (isEditing && usuario) {
      const trimmedName = (data.name ?? "").trim()
      if (trimmedName.length < 2) {
        setError("name", { type: "manual", message: "Nome deve ter pelo menos 2 caracteres" })
        return
      }
      atualizar.mutate(
        { id: usuario.id, data: { name: trimmedName, role: data.role } },
        { onSuccess: () => onOpenChange(false) }
      )
    } else {
      if (!data.email) {
        return
      }
      criar.mutate(
        { email: data.email, role: data.role },
        { onSuccess: () => onOpenChange(false) }
      )
    }
  }

  const roleLabels: Record<TeamRole, string> = {
    admin: "Administrador (Acesso total e assinatura)",
    gerente: "Gerente (Operação, cardápio, relatórios, equipe e cancelamentos)",
    operador: "Operador (Caixa PDV, dashboard e fidelidade)",
    garcom: "Garçom (Mesas, comandas e envio para cozinha)",
    cozinha: "Cozinha (Somente tela KDS)",
    novato: "Novato (Apenas consulta de saldo e resgate)",
  }

  const roleSelected = watch("role")
  const nameValue = watch("name") ?? ""
  const isEditNameInvalid = isEditing && nameValue.trim().length < 2

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Editar Membro" : "Convidar Membro"}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Edite as permissões ou o nome do usuário da sua equipe."
              : "Informe o e-mail do funcionário para enviar um convite. Ele poderá definir a senha ao aceitar."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-4">
          {isEditing && (
            <div className="space-y-2">
              <Label htmlFor="name">Nome completo</Label>
              <Input id="name" placeholder="Ex: João Silva" {...register("name")} />
              {errors.name && <span className="text-xs text-destructive">{errors.name.message?.toString()}</span>}
            </div>
          )}

          {!isEditing && (
            <div className="space-y-2">
              <Label htmlFor="email">E-mail do Funcionário</Label>
              <Input
                id="email"
                type="email"
                placeholder="Ex: joao@restaurante.com"
                {...register("email")}
              />
              {errors.email && <span className="text-xs text-destructive">{errors.email.message?.toString()}</span>}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="role">Nível de Acesso (Perfil)</Label>
            <Select value={roleSelected} onValueChange={(val) => setValue("role", val as TeamRole, { shouldValidate: true })}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione um perfil" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="gerente">Gerente</SelectItem>
                <SelectItem value="operador">Operador (Caixa)</SelectItem>
                <SelectItem value="garcom">Garçom</SelectItem>
                <SelectItem value="cozinha">Cozinha (KDS)</SelectItem>
                <SelectItem value="novato">Novato</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
              <AlertCircle className="w-3 h-3 shrink-0" />
              {roleLabels[roleSelected]}
            </p>
          </div>

          <DialogFooter className="pt-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={criar.isPending || atualizar.isPending || (!isEditing && !isValid) || isEditNameInvalid}>
              {isEditing ? "Salvar alterações" : "Enviar Convite"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
