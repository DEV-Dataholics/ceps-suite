import type { jsPDF } from 'jspdf'

let cachedLogoDataUrl: string | null | undefined

export async function loadCepsLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl !== undefined) return cachedLogoDataUrl
  try {
    const res = await fetch('/ceps-logo.png')
    if (!res.ok) {
      cachedLogoDataUrl = null
      return null
    }
    const blob = await res.blob()
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
    cachedLogoDataUrl = dataUrl
    return dataUrl
  } catch {
    cachedLogoDataUrl = null
    return null
  }
}

export function formatJuarezTimestamp(): string {
  try {
    return new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Ciudad_Juarez',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date())
  } catch {
    return new Date().toISOString().slice(0, 16).replace('T', ' ')
  }
}

export interface LetterheadOptions {
  title: string
  subtitle?: string
  internalBadge?: string
  rightLines: string[]
}

export function drawCepsLetterhead(
  doc: jsPDF,
  logoDataUrl: string | null,
  opts: LetterheadOptions
): number {
  const pageW = doc.internal.pageSize.getWidth()
  const headerH = 25

  // Navy #0A162B header bar
  doc.setFillColor(24, 24, 27)
  doc.rect(0, 0, pageW, headerH, 'F')

  // Gold #D4AF37 bottom accent line
  doc.setFillColor(212, 175, 55)
  doc.rect(0, headerH, pageW, 1.2, 'F')

  // Logo on left inside #0A162B frame
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', 8, 5.5, 48.5, 14)
    } catch {
      // Ignore image decode errors in constrained environments
    }
  }

  const textX = logoDataUrl ? 60 : 10
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.text('CEPS PASO DEL NORTE S. DE R.L. DE C.V.', textX, 7.5)

  doc.setTextColor(212, 175, 55)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.text('SEGURIDAD PRIVADA Y CUSTODIA  ·  RFC: CPN110524SLA · Ciudad Juárez, Chihuahua', textX, 12.2)

  doc.setTextColor(226, 232, 240)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.text(opts.title, textX, 17.5)

  if (opts.subtitle) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.2)
    doc.setTextColor(148, 163, 184)
    doc.text(opts.subtitle, textX, 21.8)
  }

  if (opts.internalBadge) {
    doc.setFillColor(185, 28, 28)
    doc.roundedRect(textX, 18.8, 76, 4.8, 1, 1, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.5)
    doc.text(opts.internalBadge, textX + 2, 22.1)
  }

  // Right cut box
  const boxW = Math.min(72, pageW * 0.28)
  const boxX = pageW - boxW - 8
  doc.setFillColor(17, 34, 64)
  doc.setDrawColor(212, 175, 55)
  doc.setLineWidth(0.3)
  doc.roundedRect(boxX, 3.2, boxW, 18.5, 1.5, 1.5, 'FD')

  doc.setTextColor(248, 250, 252)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  let ry = 7.6
  for (const line of opts.rightLines.slice(0, 3)) {
    doc.text(line, boxX + 2.5, ry)
    ry += 5
  }

  doc.setTextColor(10, 22, 43)
  return headerH + 6
}

export interface KpiCardItem {
  label: string
  value: string
  accent?: [number, number, number]
}

export function drawKpiStrip(doc: jsPDF, y: number, cards: KpiCardItem[], margin = 10): number {
  const pageW = doc.internal.pageSize.getWidth()
  const usableW = pageW - margin * 2
  const gap = 3
  const cardW = (usableW - gap * (cards.length - 1)) / cards.length
  const cardH = 13

  cards.forEach((c, idx) => {
    const x = margin + idx * (cardW + gap)
    doc.setFillColor(248, 250, 252)
    doc.setDrawColor(203, 213, 225)
    doc.setLineWidth(0.25)
    doc.roundedRect(x, y, cardW, cardH, 1.2, 1.2, 'FD')

    const accent = c.accent || [10, 22, 43]
    doc.setFillColor(accent[0], accent[1], accent[2])
    doc.rect(x, y, cardW, 1.4, 'F')

    doc.setTextColor(100, 116, 139)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.5)
    doc.text(c.label.toUpperCase(), x + 2.5, y + 5.3)

    doc.setTextColor(10, 22, 43)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9.5)
    doc.text(c.value, x + 2.5, y + 10.6)
  })

  return y + cardH + 5
}

export interface TableColumn {
  header: string
  width: number
  align?: 'left' | 'right' | 'center'
}

function fitText(doc: jsPDF, text: string, maxW: number): string {
  const raw = (text ?? '').toString()
  if (doc.getTextWidth(raw) <= maxW) return raw
  let s = raw
  while (s.length > 1 && doc.getTextWidth(`${s}...`) > maxW) {
    s = s.slice(0, -1)
  }
  return `${s}...`
}

export function drawAlignedTable(
  doc: jsPDF,
  startY: number,
  columns: TableColumn[],
  rows: string[][],
  onNewPage: () => number,
  margin = 10
): number {
  const pageH = doc.internal.pageSize.getHeight()
  const maxY = pageH - 16
  const totalW = columns.reduce((acc, c) => acc + c.width, 0)
  const headerH = 6.5
  const rowH = 5.6
  let y = startY

  const drawTableHeader = () => {
    doc.setFillColor(24, 24, 27)
    doc.rect(margin, y, totalW, headerH, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7)
    let x = margin
    for (const col of columns) {
      const tx =
        col.align === 'right'
          ? x + col.width - 1.8
          : col.align === 'center'
            ? x + col.width / 2
            : x + 1.8
      doc.text(fitText(doc, col.header, col.width - 3), tx, y + 4.4, {
        align: col.align || 'left',
      })
      x += col.width
    }
    y += headerH
  }

  if (y + headerH + rowH > maxY) {
    doc.addPage()
    y = onNewPage()
  }
  drawTableHeader()

  rows.forEach((row, rIdx) => {
    if (y + rowH > maxY) {
      doc.addPage()
      y = onNewPage()
      drawTableHeader()
    }
    if (rIdx % 2 === 1) {
      doc.setFillColor(248, 250, 252)
    } else {
      doc.setFillColor(255, 255, 255)
    }
    doc.rect(margin, y, totalW, rowH, 'F')
    doc.setDrawColor(226, 232, 240)
    doc.setLineWidth(0.15)
    doc.line(margin, y + rowH, margin + totalW, y + rowH)

    doc.setTextColor(10, 22, 43)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    let x = margin
    columns.forEach((col, cIdx) => {
      const val = row[cIdx] ?? ''
      const tx =
        col.align === 'right'
          ? x + col.width - 1.8
          : col.align === 'center'
            ? x + col.width / 2
            : x + 1.8
      doc.text(fitText(doc, val, col.width - 3), tx, y + 3.9, {
        align: col.align || 'left',
      })
      x += col.width
    })
    y += rowH
  })

  return y + 4
}

export function drawSignatureBlock(
  doc: jsPDF,
  y: number,
  onNewPage: () => number,
  margin = 10
): number {
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const blockH = 22
  if (y + blockH > pageH - 15) {
    doc.addPage()
    y = onNewPage()
  }

  const usableW = pageW - margin * 2
  const sigW = (usableW - 16) / 2
  const lineY = y + 12

  doc.setDrawColor(10, 22, 43)
  doc.setLineWidth(0.35)
  doc.line(margin + 6, lineY, margin + sigW - 6, lineY)
  doc.line(margin + sigW + 16 + 6, lineY, pageW - margin - 6, lineY)

  doc.setTextColor(10, 22, 43)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.text('Elaboró: Operaciones / Nóminas CEPS', margin + sigW / 2, lineY + 4.5, { align: 'center' })
  doc.text('Revisó: Cumplimiento Legal y Dirección General', margin + sigW + 16 + sigW / 2, lineY + 4.5, { align: 'center' })

  return y + blockH
}

export function addPageFooters(doc: jsPDF, margin = 10): void {
  const pages = doc.getNumberOfPages()
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setDrawColor(212, 175, 55)
    doc.setLineWidth(0.25)
    doc.line(margin, pageH - 10.5, pageW - margin, pageH - 10.5)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(100, 116, 139)
    doc.text(
      `Página ${i} de ${pages} · CEPS Paso del Norte S. de R.L. de C.V. · RFC: CPN110524SLA`,
      margin,
      pageH - 6.5
    )
  }
}
