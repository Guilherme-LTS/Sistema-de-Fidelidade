import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { OPERACAO_CAIXA } from "@/features/resgates/hooks/use-resgates"
import { autorizarWhatsapp, removerWhatsapp } from "../transacoes.api"

/** O número não fica em cache: vem com o lançamento e vive só naquele atendimento. */
export function useWhatsappDoCliente(clienteId: number) {
  const queryClient = useQueryClient()
  const comum = {
    mutationKey: [OPERACAO_CAIXA],
    onError: (error: Error) => {
      toast.error(error.message || "Não foi possível salvar o WhatsApp.")
    },
  }
  const auditoriaMudou = () => queryClient.invalidateQueries({ queryKey: ["auditoria"] })

  const autorizar = useMutation({
    ...comum,
    mutationFn: (telefone: string) => autorizarWhatsapp(clienteId, telefone),
    onSuccess: () => {
      toast.success("WhatsApp salvo.")
      auditoriaMudou()
    },
  })
  const remover = useMutation({
    ...comum,
    mutationFn: () => removerWhatsapp(clienteId),
    onSuccess: () => {
      toast.success("WhatsApp removido. Este cliente não recebe mais avisos.")
      auditoriaMudou()
    },
  })

  return { autorizar, remover }
}
