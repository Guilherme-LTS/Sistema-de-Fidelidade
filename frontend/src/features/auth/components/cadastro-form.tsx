"use client"

import { useState, useEffect } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Building2, Mail, Lock, Phone, User, Store, ArrowRight, ShieldCheck, MailCheck, Eye, EyeOff } from "lucide-react"

import { supabaseAdminClient as supabase } from "@/lib/supabase-clients"
import { mapAuthError } from "@/lib/auth/error-mapping"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { Checkbox } from "@/components/ui/checkbox"
import { routes } from "@/config/routes"
import { DOMAINS } from "@/config/domains"
import { LEGAL_VISIVEL, TERMOS_VERSAO } from "@/features/marketing/legal"
import { formatCNPJ, formatPhone, isValidCNPJ, getPasswordStrength } from "@/lib/masks"

const signupSchema = z.object({
  tenantName: z.string().min(3, { message: "O nome do estabelecimento deve ter no mínimo 3 caracteres." }),
  adminName: z.string().min(3, { message: "Seu nome deve ter no mínimo 3 caracteres." }),
  email: z.string().email({ message: "E-mail inválido." }),
  phone: z.string().min(14, { message: "Telefone inválido." }), // (XX) XXXXX-XXXX = 15 chars, or (XX) XXXX-XXXX = 14
  document: z.string().optional(),
  password: z.string()
    .min(8, { message: "A senha deve ter no mínimo 8 caracteres." })
    .regex(/[A-Z]/, { message: "A senha deve conter pelo menos uma letra maiúscula." })
    .regex(/[0-9]/, { message: "A senha deve conter pelo menos um número." }),
  confirmPassword: z.string(),
  // Sem os textos publicados não há o que aceitar: a caixa some e nada é exigido.
  termsAccepted: z.boolean().refine((aceito) => aceito || !LEGAL_VISIVEL, {
    message: "Para criar a conta, aceite os Termos de Uso.",
  }),
}).refine((data) => data.password === data.confirmPassword, {
  message: "As senhas não coincidem.",
  path: ["confirmPassword"],
}).refine((data) => {
  if (!data.document) return true;
  return isValidCNPJ(data.document);
}, {
  message: "CNPJ inválido.",
  path: ["document"],
})

type SignupFormValues = z.infer<typeof signupSchema>

export function CadastroForm() {
  const [carregando, setCarregando] = useState(false)
  const [passwordScore, setPasswordScore] = useState(0)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const router = useRouter()

  const form = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { 
      tenantName: "",
      adminName: "",
      email: "",
      phone: "",
      document: "",
      password: "", 
      confirmPassword: "",
      termsAccepted: false,
    },
    mode: "onChange",
  })

  // Watch password to update strength indicator
  const watchPassword = form.watch("password")
  
  useEffect(() => {
    setPasswordScore(getPasswordStrength(watchPassword))
  }, [watchPassword])

  // Handle Masks
  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    form.setValue("phone", formatPhone(e.target.value), { shouldValidate: true })
  }

  const handleDocumentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    form.setValue("document", formatCNPJ(e.target.value), { shouldValidate: true })
  }

  const onSubmit = async (values: SignupFormValues) => {
    setCarregando(true)
    try {
      // Limpar os dados antes de enviar
      const cleanPhone = values.phone.replace(/\D/g, "")
      const cleanDocument = values.document ? values.document.replace(/\D/g, "") : ""

      const { data, error } = await supabase.auth.signUp({
        email: values.email,
        password: values.password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=/admin/dashboard`,
          data: {
            tenantName: values.tenantName,
            adminName: values.adminName,
            phone: cleanPhone,
            document: cleanDocument,
            // O gatilho de auth.users grava o aceite na auditoria, com a data do servidor.
            ...(LEGAL_VISIVEL && { termsVersion: TERMOS_VERSAO }),
          }
        }
      })

      if (error) {
        if (error.message.includes("User already registered")) {
          throw new Error("Este e-mail já está cadastrado em nosso sistema.")
        }
        throw mapAuthError(error)
      }

      router.push(`/confirmacao-pendente?email=${encodeURIComponent(values.email)}`)
    } catch (err: any) {
      toast.error(err.message || "Erro ao realizar cadastro.")
    } finally {
      setCarregando(false)
    }
  }

  return (
    <Card className="w-full max-w-xl shadow-2xl border-border bg-card/65 backdrop-blur-md rounded-2xl relative overflow-hidden transition-all duration-300">
      <div className="absolute top-0 left-0 w-full h-[4px] bg-gradient-to-r from-primary via-emerald-500 to-teal-500" />
      
      <CardHeader className="space-y-2 text-center pt-8">
        <div className="flex justify-center mb-2">
          <div className="h-12 w-12 bg-primary/10 rounded-2xl flex items-center justify-center border border-primary/20">
            <Building2 className="h-6 w-6 text-primary" />
          </div>
        </div>
        <CardTitle className="text-2xl font-bold tracking-tight text-foreground">
          Crie sua Conta
        </CardTitle>
        <CardDescription className="text-muted-foreground text-xs px-4">
          Preencha os dados abaixo para configurar seu programa de fidelidade.
        </CardDescription>
      </CardHeader>

      <CardContent>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Nome do Restaurante */}
            <div className="space-y-2">
              <Label htmlFor="tenantName" className="text-xs font-semibold text-foreground/80">
                Nome do Estabelecimento *
              </Label>
              <div className="relative">
                <Store className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="tenantName"
                  placeholder="Seu Estabelecimento"
                  className="pl-10 h-10 border-border focus:shadow-md transition-all duration-200"
                  {...form.register("tenantName")}
                />
              </div>
              {form.formState.errors.tenantName && (
                <p className="text-xs text-destructive mt-1">{form.formState.errors.tenantName.message}</p>
              )}
            </div>

            {/* CNPJ */}
            <div className="space-y-2">
              <Label htmlFor="document" className="text-xs font-semibold text-foreground/80">
                CNPJ (Opcional)
              </Label>
              <div className="relative">
                <ShieldCheck className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="document"
                  placeholder="00.000.000/0000-00"
                  className="pl-10 h-10 border-border focus:shadow-md transition-all duration-200"
                  {...form.register("document")}
                  onChange={handleDocumentChange}
                />
              </div>
              {form.formState.errors.document && (
                <p className="text-xs text-destructive mt-1">{form.formState.errors.document.message}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Nome do Admin */}
            <div className="space-y-2">
              <Label htmlFor="adminName" className="text-xs font-semibold text-foreground/80">
                Seu Nome *
              </Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="adminName"
                  placeholder="João da Silva"
                  className="pl-10 h-10 border-border focus:shadow-md transition-all duration-200"
                  {...form.register("adminName")}
                />
              </div>
              {form.formState.errors.adminName && (
                <p className="text-xs text-destructive mt-1">{form.formState.errors.adminName.message}</p>
              )}
            </div>

            {/* Telefone */}
            <div className="space-y-2">
              <Label htmlFor="phone" className="text-xs font-semibold text-foreground/80">
                Telefone/WhatsApp *
              </Label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="phone"
                  placeholder="(00) 00000-0000"
                  className="pl-10 h-10 border-border focus:shadow-md transition-all duration-200"
                  {...form.register("phone")}
                  onChange={handlePhoneChange}
                />
              </div>
              {form.formState.errors.phone && (
                <p className="text-xs text-destructive mt-1">{form.formState.errors.phone.message}</p>
              )}
            </div>
          </div>

          {/* Email */}
          <div className="space-y-2">
            <Label htmlFor="email" className="text-xs font-semibold text-foreground/80">
              E-mail *
            </Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                placeholder="contato@empresa.com.br"
                className="pl-10 h-10 border-border focus:shadow-md transition-all duration-200"
                {...form.register("email")}
              />
            </div>
            {form.formState.errors.email && (
              <p className="text-xs text-destructive mt-1">{form.formState.errors.email.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Senha */}
            <div className="space-y-2">
              <Label htmlFor="password" className="text-xs font-semibold text-foreground/80">
                Senha *
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  className="pl-10 pr-10 h-10 border-border focus:shadow-md transition-all duration-200"
                  {...form.register("password")}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              
              {/* Força da Senha */}
              {watchPassword.length > 0 && (
                <div className="flex gap-1 mt-1.5 h-1.5 w-full rounded-full overflow-hidden bg-muted">
                  <div className={`h-full transition-all duration-500 ${passwordScore >= 1 ? (passwordScore >= 3 ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-destructive'} w-1/4`} />
                  <div className={`h-full transition-all duration-500 ${passwordScore >= 2 ? (passwordScore >= 3 ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-transparent'} w-1/4`} />
                  <div className={`h-full transition-all duration-500 ${passwordScore >= 3 ? 'bg-emerald-500' : 'bg-transparent'} w-1/4`} />
                  <div className={`h-full transition-all duration-500 ${passwordScore >= 4 ? 'bg-emerald-500' : 'bg-transparent'} w-1/4`} />
                </div>
              )}

              {form.formState.errors.password && (
                <p className="text-xs text-destructive mt-1">{form.formState.errors.password.message}</p>
              )}
            </div>

            {/* Confirmar Senha */}
            <div className="space-y-2">
              <Label htmlFor="confirmPassword" className="text-xs font-semibold text-foreground/80">
                Confirmar Senha *
              </Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="confirmPassword"
                  type={showConfirmPassword ? "text" : "password"}
                  placeholder="••••••••"
                  className="pl-10 pr-10 h-10 border-border focus:shadow-md transition-all duration-200"
                  {...form.register("confirmPassword")}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {form.formState.errors.confirmPassword && (
                <p className="text-xs text-destructive mt-1">{form.formState.errors.confirmPassword.message}</p>
              )}
            </div>
          </div>

          {LEGAL_VISIVEL && (
            <div className="space-y-1 pt-2">
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="termsAccepted"
                  className="mt-0.5"
                  checked={form.watch("termsAccepted")}
                  onCheckedChange={(checked) => form.setValue("termsAccepted", checked === true, { shouldValidate: true })}
                  aria-invalid={!!form.formState.errors.termsAccepted}
                  aria-describedby={form.formState.errors.termsAccepted ? "termsAccepted-erro" : undefined}
                />
                <Label htmlFor="termsAccepted" className="block text-sm font-normal leading-relaxed text-muted-foreground">
                  Li e aceito os{" "}
                  <a href={`${DOMAINS.landing}/termos`} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-4">Termos de Uso</a>{" "}
                  e li a{" "}
                  <a href={`${DOMAINS.landing}/privacidade`} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-4">Política de Privacidade</a>.
                </Label>
              </div>
              {form.formState.errors.termsAccepted && (
                <p id="termsAccepted-erro" className="text-xs text-destructive">{form.formState.errors.termsAccepted.message}</p>
              )}
            </div>
          )}

          <Button
            type="submit"
            className="w-full h-11 mt-4 font-medium bg-primary hover:bg-primary/95 text-primary-foreground shadow-lg shadow-primary/25 hover:shadow-xl hover:scale-[1.01] transition-all duration-200"
            disabled={carregando}
          >
            {carregando ? (
              <>
                <Spinner className="mr-2 h-4 w-4" /> Criando Conta...
              </>
            ) : (
              <>
                Criar Conta Grátis <ArrowRight className="ml-2 h-4 w-4" />
              </>
            )}
          </Button>
        </form>
      </CardContent>

      <CardFooter className="flex flex-col gap-3 justify-center border-t border-border/40 pt-4 bg-muted/20 pb-6 rounded-b-2xl">
        <div className="text-xs text-center text-muted-foreground">
          Já possui uma conta?{" "}
          <button
            type="button"
            className="font-semibold text-primary hover:underline"
            onClick={() => router.push(routes.auth.login)}
          >
            Fazer Login
          </button>
        </div>
      </CardFooter>
    </Card>
  )
}
