import { cn } from "@/lib/utils"
import { SectionHeading } from "../components/section-heading"

const itens = [
  ["2 Casquinha", "R$ 16,00"],
  ["1 Milk-shake", "R$ 22,00"],
  ["1 Água com gás", "R$ 6,00"],
]

const mesas = [
  { nome: "M1", status: "Livre" },
  { nome: "M2", status: "R$ 84,00" },
  { nome: "M3", status: "Livre" },
  { nome: "M4", status: "R$ 37,50" },
  { nome: "M5", status: "R$ 112,00" },
  { nome: "M6", status: "Livre" },
]

const cozinha = [
  ["Fila", "#018", "1 X-salada, sem cebola"],
  ["Preparo", "#017", "2 Batata frita"],
  ["Prontos", "#016", "1 Milk-shake"],
]

/** Pronta, mas só aparece com MOSTRAR_PDV em content.ts. Não anuncia preço nem emissão fiscal. */
export function PdvSection() {
  return (
    <section id="pdv" className="scroll-mt-16 bg-foreground px-5 py-20 text-white lg:scroll-mt-20 lg:px-8 lg:py-28">
      <div className="mx-auto max-w-6xl">
        <SectionHeading
          title="Um caixa que já nasce com fidelidade"
          text="Balcão, mesas e cozinha no mesmo lugar. O CPF entra na venda, e os pontos ou o cashback saem junto, sem digitar duas vezes."
          textClassName="text-white/75"
        />
        <div className="mt-14 grid gap-12 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <div className="self-start rounded-[2rem] bg-white p-6 text-foreground sm:p-8">
            <h3 className="text-xl font-bold">Balcão</h3>
            <ul className="mt-5 divide-y divide-border">
              {itens.map(([nome, valor]) => (
                <li key={nome} className="flex justify-between gap-4 py-3">
                  <span>{nome}</span>
                  <span className="tabular-nums">{valor}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex justify-between gap-4 rounded-xl bg-muted px-4 py-3 text-primary">
              <span className="font-semibold">Cliente ganha</span>
              <span className="font-semibold tabular-nums">44 pontos</span>
            </div>
            <div className="mt-5 flex items-baseline justify-between gap-4">
              <span className="font-semibold">Total</span>
              <span className="font-heading text-4xl font-bold">R$ 44,00</span>
            </div>
          </div>
          <div className="space-y-12">
            <div>
              <h3 className="text-xl font-bold">Mesas e comandas</h3>
              <p className="mt-2 leading-7 text-white/75">Transfira, junte, divida a conta e veja o que está aberto.</p>
              <ul className="mt-5 grid grid-cols-3 gap-2">
                {mesas.map((mesa) => (
                  <li
                    key={mesa.nome}
                    className={cn("rounded-xl px-3 py-3 text-sm", mesa.status === "Livre" ? "bg-white/10" : "bg-secondary/60")}
                  >
                    <span className="block font-bold">{mesa.nome}</span>
                    <span className="tabular-nums">{mesa.status}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-xl font-bold">Cozinha</h3>
              <p className="mt-2 leading-7 text-white/75">O pedido aparece na tela da cozinha assim que é lançado.</p>
              <ul className="mt-5 divide-y divide-white/15 border-y border-white/15">
                {cozinha.map(([etapa, pedido, item]) => (
                  <li key={pedido} className="grid grid-cols-[4.5rem_3rem_1fr] gap-3 py-3 text-sm">
                    <span className="font-semibold">{etapa}</span>
                    <span className="tabular-nums text-white/75">{pedido}</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
        <p className="mt-10 text-sm text-white/75">Telas ilustrativas, com dados de exemplo.</p>
      </div>
    </section>
  )
}
