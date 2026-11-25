import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { fmtDate, fmtDateTime, money, titleCase } from '../lib/format'
import { signedUrl, type Bucket } from '../storage/files'
import type { ReportArchive } from '../types/db'

const NAVY: [number, number, number] = [17, 31, 59]
const GOLD: [number, number, number] = [184, 150, 78]
const MUTED: [number, number, number] = [91, 107, 136]

/** Fetch an image through a signed URL and return a data URL sized for the PDF. */
async function imageData(bucket: Bucket, path: string, maxW = 600): Promise<{ data: string; w: number; h: number } | null> {
  try {
    const url = await signedUrl(bucket, path)
    if (!url) return null
    const blob = await (await fetch(url)).blob()
    const bmp = await createImageBitmap(blob)
    const scale = Math.min(1, maxW / bmp.width)
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale)
    c.height = Math.round(bmp.height * scale)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    return { data: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height }
  } catch {
    return null
  }
}

export interface PdfMeta { churchName: string; repositoryName: string }

/** Build the report PDF from the archived snapshot (never from live data). */
export async function buildReportPdf(r: ReportArchive, meta: PdfMeta): Promise<jsPDF> {
  const s = r.snapshot
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const M = 16
  let y = 0

  const heading = (text: string) => {
    if (y > 250) { doc.addPage(); y = 22 }
    y += 6
    doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...NAVY).text(text, M, y)
    doc.setDrawColor(...GOLD).setLineWidth(0.6).line(M, y + 2, M + 24, y + 2)
    y += 8
  }
  const para = (text: string, size = 10) => {
    doc.setFont('helvetica', 'normal').setFontSize(size).setTextColor(30, 30, 30)
    const lines = doc.splitTextToSize(text, W - 2 * M)
    for (const line of lines) {
      if (y > 275) { doc.addPage(); y = 22 }
      doc.text(line, M, y)
      y += size * 0.45
    }
    y += 2
  }
  const table = (head: string[], body: (string | number)[][], opts: { right?: number[] } = {}) => {
    autoTable(doc, {
      startY: y, head: [head], body, margin: { left: M, right: M, top: 22, bottom: 18 },
      styles: { fontSize: 8.5, cellPadding: 1.6, textColor: [30, 30, 30] },
      headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [247, 246, 242] },
      columnStyles: Object.fromEntries((opts.right ?? []).map((i) => [i, { halign: 'right' }])),
    })
    y = (doc as any).lastAutoTable.finalY + 6
  }

  // Title block
  doc.setFillColor(...NAVY).rect(0, 0, W, 38, 'F')
  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(255).text(meta.churchName, M, 16)
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(...GOLD).text(`${meta.repositoryName} — ${r.title}`, M, 24)
  doc.setFontSize(9).setTextColor(220).text(`Reporting period: ${fmtDate(r.period_start)} – ${fmtDate(r.period_end)}   ·   Generated ${fmtDateTime(r.generated_at)} (Africa/Windhoek)`, M, 31)
  y = 48
  doc.setFontSize(9).setTextColor(...MUTED).text(`Scope: ${titleCase(r.scope)} · Status: ${titleCase(r.status)} · All financial figures in NAD from verified ledger entries only.`, M, y)
  y += 4

  const n = r.narrative ?? {}
  if (n.highlights) { heading('Highlights'); para(n.highlights) }

  if (s.financial) {
    const f = s.financial
    heading('A. Financial report')
    table(['', 'Amount (NAD)'], [
      ['Opening balance', money(f.opening_balance)], ['Total contributions received', money(f.total_contributions)], ['Total expenditure', money(f.total_expenditure)],
      ['Adjustments and reversals (net)', money(f.adjustments_net)], ['Closing balance', money(f.closing_balance)],
    ], { right: [1] })
    if (f.contribution_breakdown.length) table(['Contribution category', 'Total'], f.contribution_breakdown.map((c) => [c.category, money(c.total)]), { right: [1] })
    if (f.expenditure_breakdown.length) table(['Expenditure category', 'Total'], f.expenditure_breakdown.map((c) => [c.category, money(c.total)]), { right: [1] })
    if (f.monthly.length > 1) table(['Month', 'Contributions', 'Expenditure', 'Adjustments'], f.monthly.map((m) => [m.month, money(m.income), money(m.expenditure), money(m.adjustments)]), { right: [1, 2, 3] })
    if (s.adjustments?.length) table(['Reference', 'Date', 'Description', 'Amount'], s.adjustments.map((a) => [a.reference, fmtDate(a.date), a.description, money(a.amount)]), { right: [3] })
  }

  const photos: { bucket: Bucket; path: string; caption: string }[] = []
  if (s.donations) {
    const d = s.donations
    heading('B. Donations report')
    para(`Financial donations: ${d.financial_count} (${money(d.financial_total)}). Non-financial donations: ${d.non_financial_count} (estimated value ${money(d.non_financial_estimated_value)}).`)
    if (d.items.length) table(['Ref', 'Date', 'Donation', 'Donor', 'Qty', 'Value'], d.items.map((i) => [
      i.reference, fmtDate(i.date), i.title, i.donor, i.quantity ? `${i.quantity} ${i.unit ?? ''}` : '—', i.kind === 'financial' ? money(i.amount) : i.estimated_value ? `~${money(i.estimated_value)}` : '—',
    ]), { right: [5] })
    for (const i of d.items) if (i.cover_photo) photos.push({ bucket: i.cover_photo.bucket as Bucket, path: i.cover_photo.path, caption: i.title })
  }
  if (s.outreach) {
    heading('C. Outreach activities')
    if (!s.outreach.length) para('No approved activities in this period.')
    else table(['Ref', 'Date', 'Activity', 'Location', 'Participants', 'Beneficiaries'], s.outreach.map((a) => [a.reference, fmtDate(a.date), a.name, a.location ?? '—', a.participants, a.beneficiaries ?? '—']), { right: [4, 5] })
    for (const a of s.outreach) {
      if (a.outcomes) para(`${a.name} — outcomes: ${a.outcomes}`, 9)
      if (a.cover_photo) photos.push({ bucket: 'outreach-media', path: a.cover_photo, caption: a.name })
    }
  }
  if (s.meetings) {
    const m = s.meetings
    heading('D. Meetings')
    para(`Scheduled: ${m.scheduled} · Held: ${m.held} · Cancelled: ${m.cancelled}`)
    if (m.items.length) table(['Date', 'Meeting', 'Status', 'Present', 'Apologies'], m.items.map((x) => [fmtDateTime(x.starts_at), x.title, titleCase(x.status), x.present, x.apologies]), { right: [3, 4] })
    for (const x of m.items) if (x.resolutions) para(`Resolutions — ${x.title}: ${x.resolutions}`, 9)
  }

  heading('E. General summary')
  if (n.developments) { para('Important developments', 9); para(n.developments) }
  if (s.outstanding) para(`Outstanding matters at generation: ${s.outstanding.pending_donations} donation submission(s), ${s.outstanding.pending_financial} financial entr(y/ies) and ${s.outstanding.pending_activities} activity record(s) awaiting verification.`)
  if (n.outstanding) para(n.outstanding)
  if (n.recommendations) { para('Recommendations', 9); para(n.recommendations) }

  if (photos.length) {
    doc.addPage(); y = 22
    heading('Photographic documentation')
    const cols = 3, gap = 4, cw = (W - 2 * M - gap * (cols - 1)) / cols, ch = cw * 0.72
    let col = 0
    for (const p of photos.slice(0, 18)) {
      const img = await imageData(p.bucket, p.path)
      if (!img) continue
      if (y + ch + 8 > 280) { doc.addPage(); y = 22; col = 0 }
      const x = M + col * (cw + gap)
      const ratio = Math.min(cw / img.w, ch / img.h)
      doc.addImage(img.data, 'JPEG', x + (cw - img.w * ratio) / 2, y, img.w * ratio, img.h * ratio)
      doc.setFontSize(7.5).setTextColor(...MUTED).text(doc.splitTextToSize(p.caption, cw)[0], x, y + ch + 3.5)
      col = (col + 1) % cols
      if (col === 0) y += ch + 8
    }
  }

  // Running header + page numbers
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    if (i > 1) {
      doc.setFontSize(8).setTextColor(...MUTED).text(`${meta.churchName} · ${r.title}`, M, 12)
      doc.setDrawColor(220).setLineWidth(0.2).line(M, 14, W - M, 14)
    }
    doc.setFontSize(8).setTextColor(...MUTED)
    doc.text(`Page ${i} of ${pages}`, W - M, 290, { align: 'right' })
    doc.text(`Generated ${fmtDateTime(r.generated_at)}`, M, 290)
  }
  return doc
}
