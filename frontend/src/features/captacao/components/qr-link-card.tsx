"use client"

import { useRef, useState, type ReactNode } from "react"
import { QRCodeCanvas } from "qrcode.react"
import { Check, Copy, Download, QrCode } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

interface QrLinkCardProps {
  title: string
  description: ReactNode
  url: string
  copyLabel: string
  copiedMessage: string
  downloadName: string
  /** Ação principal; quando existe, baixar o PNG vira secundário. */
  action?: ReactNode
}

export function QrLinkCard({ title, description, url, copyLabel, copiedMessage, downloadName, action }: QrLinkCardProps) {
  const qrWrapperRef = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      toast.success(copiedMessage)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error("Não foi possível copiar o link automaticamente.")
    }
  }

  const handleDownloadQr = () => {
    const canvas = qrWrapperRef.current?.querySelector("canvas")
    if (!canvas) {
      toast.error("QR Code ainda não disponível para download.")
      return
    }
    const link = document.createElement("a")
    link.href = canvas.toDataURL("image/png")
    link.download = downloadName
    link.click()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <QrCode className="w-5 h-5 text-primary" />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {url ? (
          <>
            <div ref={qrWrapperRef} className="mx-auto w-fit rounded-xl border bg-white p-4 shadow-sm">
              <QRCodeCanvas value={url} size={176} bgColor="#FFFFFF" fgColor="#0D1F16" level="M" />
            </div>
            <div className="rounded-lg bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground break-all font-mono border">
              {url}
            </div>
            <div className="flex flex-col gap-2">
              {action}
              <Button type="button" variant="outline" onClick={handleCopyLink}>
                {copied ? <Check className="w-4 h-4 mr-2 text-emerald-600" /> : <Copy className="w-4 h-4 mr-2" />}
                {copied ? "Link copiado!" : copyLabel}
              </Button>
              <Button type="button" variant={action ? "outline" : "default"} onClick={handleDownloadQr}>
                <Download className="w-4 h-4 mr-2" />
                Baixar PNG do QR Code
              </Button>
            </div>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            Não foi possível gerar o link da sua loja. Atualize a página e, se continuar, fale com o suporte.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
