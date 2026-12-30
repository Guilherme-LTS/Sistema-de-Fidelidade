import { QRCodeSVG } from "qrcode.react"
import { cn } from "@/lib/utils"

export interface DadosDoCartaz {
  loja: string
  logoUrl?: string | null
  titulo: string
  /** Regra de ganho, uma frase por linha. */
  regra?: string
  premios: { id: number; nome: string; custo: string }[]
  /** Aparecem no lugar dos prêmios quando não há nenhum. */
  passos: string[]
  url: string
}

/**
 * Arte do cartaz. Todas as medidas são em `cqw` (1% da largura da folha), então a mesma arte serve
 * para a prévia na tela, para o A4 e para o A5. As cores são fixas: papel não tem modo escuro.
 */
export function Cartaz({ loja, logoUrl, titulo, regra, premios, passos, url }: DadosDoCartaz) {
  // A folha tem altura fixa: textos longos diminuem e, em último caso, a lista do meio é que corta.
  // O QR Code, no rodapé, nunca sai da folha.
  const custosLongos = premios.some((p) => p.custo.length > 20)
  // Maiúsculas, "m" e "w" ocupam cerca de uma vez e meia uma letra comum.
  const letrasLargas = titulo.match(/[\p{Lu}mw]/gu)?.length ?? 0
  const tituloLongo = custosLongos || titulo.length + letrasLargas / 2 > 27
  const premiosLongos = custosLongos || premios.some((p) => p.nome.length > 26 || p.custo.length > 16)
  const [dominio, slug] = url.replace(/^https?:\/\//, "").split("/fidelidade/")

  return (
    <div className="[container-type:inline-size] aspect-[210/297] w-full overflow-hidden bg-white text-[#0D1F16] [print-color-adjust:exact]">
      <div className="flex h-full flex-col gap-[3.5cqw] p-[5cqw]">
        <div className="flex items-center gap-[3cqw]">
          {logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" className="size-[12cqw] shrink-0 rounded-full object-cover" />
          )}
          <p className="line-clamp-2 pb-[0.1em] font-heading text-[5cqw] font-bold leading-[1.15] [overflow-wrap:anywhere]">{loja}</p>
        </div>

        <div className="shrink-0 rounded-[4cqw] bg-[#006323] p-[5cqw] text-white">
          <p
            className={cn(
              "font-heading font-bold tracking-tight [overflow-wrap:anywhere]",
              // Tamanho e entrelinha juntos: o `cn` descarta uma entrelinha que venha antes do tamanho.
              tituloLongo ? "text-[7.8cqw]/[1.05]" : "text-[11.5cqw]/[1.05]"
            )}
          >
            {titulo}
          </p>
          {regra && <p className="mt-[2.5cqw] whitespace-pre-line [overflow-wrap:anywhere] text-[3.9cqw] font-medium leading-[1.3]">{regra}</p>}
        </div>

        {premios.length > 0 ? (
          <ul className={cn("flex min-h-0 flex-1 flex-col justify-center overflow-hidden divide-y-[0.25cqw] divide-[#D1E3D8]", premiosLongos ? "text-[3.6cqw]" : "text-[5cqw]")}>
            {premios.map((premio) => (
              <li key={premio.id} className="flex items-center justify-between gap-[4cqw] py-[0.4em]">
                <span className="line-clamp-2 min-w-0 font-medium leading-[1.2] [overflow-wrap:anywhere]">{premio.nome}</span>
                <span
                  className={cn(
                    "max-w-[45%] shrink-0 text-right font-heading font-bold text-[#006323] [overflow-wrap:anywhere]",
                    custosLongos ? "text-[2.6cqw]/[1.2]" : "leading-[1.2]"
                  )}
                >
                  {premio.custo}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <ol className="flex min-h-0 flex-1 overflow-hidden flex-col justify-center gap-[3cqw]">
            {passos.map((passo, i) => (
              <li key={passo} className="flex items-center gap-[3cqw] [overflow-wrap:anywhere] text-[5cqw] font-medium leading-[1.2]">
                <span className="flex size-[8cqw] shrink-0 items-center justify-center rounded-full bg-[#E2EFE6] font-heading text-[4.4cqw] font-bold text-[#006323]">
                  {i + 1}
                </span>
                {passo}
              </li>
            ))}
          </ol>
        )}

        <div className="flex shrink-0 items-center gap-[4cqw]">
          <QRCodeSVG value={url} level="M" marginSize={4} bgColor="#FFFFFF" fgColor="#0D1F16" className="-m-[2cqw] size-[34cqw] shrink-0" />
          <div className="min-w-0 space-y-[2cqw]">
            <p className="font-heading text-[6.4cqw] font-bold leading-[1.1]">Veja seu saldo</p>
            <p className="text-[3.8cqw] leading-[1.35]">Aponte a câmera do celular para o código.</p>
            <p className="text-[2.3cqw] leading-[1.35] text-[#4B6B58] [overflow-wrap:anywhere]">
              {dominio}/fidelidade/<wbr />{slug}
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-light.png" alt="Pontus" className="h-[4.5cqw] w-auto" />
          </div>
        </div>
      </div>
    </div>
  )
}
