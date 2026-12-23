import { businessLine, formatCell, isNumericType, type ReportDoc, type ReportHeader, type ReportSection } from './report'

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function sectionHtml(section: ReportSection, urdu: boolean): string {
  const head = section.columns
    .map((c) => `<th class="${isNumericType(c.type) ? 'num' : ''}">${esc(c.header)}</th>`)
    .join('')
  const rowHtml = (cells: Record<string, unknown>, cls: string, tags?: Record<string, string>): string =>
    `<tr class="${cls}">` +
    section.columns
      .map((c) => {
        const v = cells[c.key] as string | number | null
        const tag = tags?.[c.key]
        return (
          `<td class="${isNumericType(c.type) ? 'num' : ''}">${esc(formatCell(c.type, v ?? null, urdu))}` +
          (tag ? ` <span class="tag">${esc(tag)}</span>` : '') +
          '</td>'
        )
      })
      .join('') +
    '</tr>'
  const body =
    section.rows.length === 0
      ? `<tr><td class="empty" colspan="${section.columns.length}">${esc(section.emptyText ?? 'No records')}</td></tr>`
      : section.rows.map((r) => rowHtml(r.cells, r.style ?? '', r.tags)).join('')
  const foot = section.totals ? `<tfoot>${rowHtml(section.totals.cells, 'bold')}</tfoot>` : ''
  return (
    (section.heading ? `<h3>${esc(section.heading)}</h3>` : '') +
    `<table>${section.hideHeader ? '' : `<thead><tr>${head}</tr></thead>`}<tbody>${body}</tbody>${foot}</table>`
  )
}

/** Full standalone HTML page for printing / PDF. One line per row (nowrap), landscape for wide ledgers. */
export function renderReportHtml(doc: ReportDoc, header: ReportHeader, paper: 'A4' | 'Legal'): string {
  const maxCols = Math.max(...doc.sections.map((s) => s.columns.length), 1)
  const sideCols = doc.sideBySide ? doc.sections.slice(0, 2).reduce((n, s) => n + s.columns.length, 0) : 0
  const widest = Math.max(maxCols, sideCols)
  const fontPt = widest >= 18 ? 6.5 : widest >= 14 ? 7.5 : widest >= 10 ? 8.5 : 9.5
  const size = `${paper} ${doc.landscape ? 'landscape' : 'portrait'}`
  const urdu = doc.urduSides === true

  let sections: string
  if (doc.sideBySide && doc.sections.length >= 2) {
    const [a, b, ...rest] = doc.sections as [ReportSection, ReportSection, ...ReportSection[]]
    sections =
      `<div class="side"><div>${sectionHtml(a, urdu)}</div><div>${sectionHtml(b, urdu)}</div></div>` +
      rest.map((s) => sectionHtml(s, urdu)).join('')
  } else {
    sections = doc.sections.map((s) => sectionHtml(s, urdu)).join('')
  }

  const biz = businessLine(header, doc).map(esc).join(' &nbsp;|&nbsp; ')
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${esc(doc.title)}</title>
<style>
  @page { size: ${size}; margin: 8mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, sans-serif; font-size: ${fontPt}pt; color: #000; margin: 0; }
  .hdr { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 1.5px solid #000; padding-bottom: 4px; margin-bottom: 6px; }
  .hdr h1 { font-size: 1.6em; margin: 0; }
  .hdr h2 { font-size: 1.25em; margin: 0; text-align: right; }
  .hdr .biz, .hdr .sub { font-size: 0.95em; color: #333; }
  .hdr .sub { text-align: right; }
  h3 { font-size: 1.1em; margin: 8px 0 3px; }
  table { border-collapse: collapse; width: 100%; }
  thead { display: table-header-group; }
  tfoot { display: table-row-group; }
  tr { page-break-inside: avoid; }
  th, td { border: 0.5px solid #888; padding: 1.5px 4px; white-space: nowrap; text-align: left; }
  th { background: #e8e8e8; font-weight: 600; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  tr.bold td { font-weight: 700; background: #f3f3f3; }
  tr.muted td { color: #555; font-style: italic; }
  td.empty { text-align: center; color: #666; padding: 8px; }
  .tag { display: inline-block; font-size: 0.8em; font-weight: 600; padding: 0 3px; border: 0.5px solid #555; border-radius: 3px; }
  .side { display: flex; gap: 8px; align-items: flex-start; }
  .side > div { flex: 1 1 0; min-width: 0; }
  .notes { margin-top: 6px; color: #333; }
  .side + h3, .side + table { margin-top: 10px; }
  .printed { margin-top: 6px; font-size: 0.85em; color: #666; }
</style></head>
<body>
  <div class="hdr">
    <div><h1>${esc(header.businessName || 'GreyBook')}</h1><div class="biz">${biz}</div></div>
    <div><h2>${esc(doc.title)}</h2>${(doc.subtitle ?? []).map((s) => `<div class="sub">${esc(s)}</div>`).join('')}</div>
  </div>
  ${sections}
  ${(doc.notes ?? []).length ? `<div class="notes">${(doc.notes ?? []).map(esc).join('<br>')}</div>` : ''}
  <div class="printed">Printed on ${esc(header.printedOn)}</div>
</body></html>`
}
