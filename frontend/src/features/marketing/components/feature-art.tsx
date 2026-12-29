import type { ReactNode } from "react"
import { CalendarClock, Gift, Mail, QrCode, User, UserCog } from "lucide-react"
import { SceneRow, StampCard, Stars } from "./illustrations"

/** Cena de cada recurso, usada na página inicial e em Recursos. */
export const FEATURE_ART: Record<"pontos" | "cashback" | "avisos" | "avaliacoes" | "painel" | "equipe", ReactNode> = {
  pontos: (
    <div className="w-full">
      <StampCard filled={10} />
      <p className="mt-3 text-sm font-semibold">Prêmio liberado</p>
    </div>
  ),
  cashback: (
    <div className="w-full">
      <p className="text-sm">Saldo</p>
      <p className="whitespace-nowrap font-heading text-3xl font-bold tracking-tight">R$ 14,40</p>
      <p className="mt-1 text-sm text-muted-foreground">Vale na próxima visita</p>
    </div>
  ),
  avisos: (
    <div className="w-full space-y-2">
      <SceneRow icon={Gift}>Seu prêmio está liberado</SceneRow>
      <SceneRow icon={CalendarClock}>Saldo vence em 5 dias</SceneRow>
      <SceneRow icon={Mail}>Sentimos sua falta</SceneRow>
    </div>
  ),
  avaliacoes: (
    <div className="grid justify-items-center gap-3">
      <QrCode className="size-20" />
      <Stars />
    </div>
  ),
  painel: (
    <div className="w-full">
      <div className="flex h-28 items-end gap-2">
        {[38, 54, 48, 72, 96].map((altura, i) => (
          <span key={altura} style={{ height: `${altura}%` }} className={i === 4 ? "flex-1 rounded-t-md bg-primary" : "flex-1 rounded-t-md bg-secondary"} />
        ))}
      </div>
      <p className="mt-3 text-sm font-semibold">Vendas de quem voltou</p>
    </div>
  ),
  equipe: (
    <div className="w-full space-y-2">
      <SceneRow icon={UserCog}>Administrador</SceneRow>
      <SceneRow icon={User}>Caixa da manhã</SceneRow>
      <SceneRow icon={User}>Caixa da noite</SceneRow>
    </div>
  ),
}
