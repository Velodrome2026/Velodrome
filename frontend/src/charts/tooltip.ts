// HTML for chart tooltips: a title, then one row per value. Text typed into the team forms must
// pass through escapeHtml (lib/format) before it gets here.

/** The tooltip's first line: a date, a week, a rider. */
export const tooltipTitle = (text: string) => `<div style="margin-bottom:6px;font-weight:600">${text}</div>`

/** A label and its value. `color` adds the series' colour line in front of the label. */
export function tooltipRow(label: string, value: string, color?: string): string {
  const mark = color ? `<span style="width:14px;height:3px;border-radius:2px;background:${color}"></span>` : ''
  return (
    `<div style="display:flex;align-items:center;gap:8px;min-width:150px">${mark}` +
    `<span style="flex:1">${label}</span><strong style="font-variant-numeric:tabular-nums">${value}</strong></div>`
  )
}
