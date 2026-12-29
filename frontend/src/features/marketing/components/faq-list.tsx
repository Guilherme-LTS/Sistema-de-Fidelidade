import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"

export function FaqList({ items }: { items: ReadonlyArray<{ q: string; a: string }> }) {
  return (
    <Accordion type="single" collapsible className="border-t border-border">
      {items.map((item) => (
        <AccordionItem key={item.q} value={item.q} className="last:border-b">
          <AccordionTrigger className="py-5 text-base focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground focus-visible:outline-solid font-semibold sm:text-lg [&>svg]:size-5 [&>svg]:text-foreground sm:[&>svg]:translate-y-1">{item.q}</AccordionTrigger>
          <AccordionContent className="max-w-prose pb-6 text-base leading-7 text-muted-foreground">{item.a}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
