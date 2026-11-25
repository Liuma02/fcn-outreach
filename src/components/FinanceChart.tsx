import { Table2, BarChart3 } from 'lucide-react'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useTheme } from '../hooks/useTheme'
import { money } from '../lib/format'
import { cx } from './ui'

// Validated (dataviz validate_palette.js): light vs #fcfcfb, dark vs #111f3b — all checks pass.
const SERIES = {
  light: { income: '#3A62C9', expenditure: '#B9740F', grid: 'rgba(11,21,41,0.08)', axis: '#5b6b88' },
  dark: { income: '#6487E8', expenditure: '#C5851F', grid: 'rgba(255,255,255,0.08)', axis: '#a9bbdc' },
}

export interface MonthPoint { month: string; income: number; expenditure: number; adjustments?: number }

function monthLabel(m: string) {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })
}

function compact(v: number) {
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}m`
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(0)}k`
  return String(v)
}

/** Monthly contributions vs expenditure (verified ledger entries only). */
export function FinanceChart({ data, height = 240 }: { data: MonthPoint[]; height?: number }) {
  const { resolved } = useTheme()
  const c = SERIES[resolved]
  const [table, setTable] = useState(false)
  const rows = data.map((d) => ({ ...d, income: Number(d.income), expenditure: Number(d.expenditure), label: monthLabel(d.month) }))

  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-5 pb-2">
        <div className="flex items-center gap-4 text-xs text-navy-600 dark:text-navy-200" aria-label="Legend">
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.income }} />Contributions</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.expenditure }} />Expenditure</span>
        </div>
        <button onClick={() => setTable((t) => !t)} className="inline-flex items-center gap-1 text-xs text-navy-500 hover:text-navy-800 dark:text-navy-300 dark:hover:text-white"
          aria-label={table ? 'Show chart' : 'Show table'}>
          {table ? <BarChart3 className="size-3.5" /> : <Table2 className="size-3.5" />}{table ? 'Chart' : 'Table'}
        </button>
      </div>
      {table ? (
        <div className="px-5 pb-4 overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead><tr className="text-left text-xs text-navy-500"><th className="py-1.5">Month</th><th className="text-right">Contributions</th><th className="text-right">Expenditure</th><th className="text-right">Net</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.month} className="border-t border-navy-900/5 dark:border-white/10">
                  <td className="py-1.5">{r.label} {r.month.slice(0, 4)}</td>
                  <td className="text-right">{money(r.income)}</td>
                  <td className="text-right">{money(r.expenditure)}</td>
                  <td className={cx('text-right', r.income - r.expenditure < 0 && 'text-red-600 dark:text-red-300')}>{money(r.income - r.expenditure)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ height }} className="px-2 pb-3">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} barGap={2} barCategoryGap="28%" margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={c.grid} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: c.axis, fontSize: 11 }} />
              <YAxis tickLine={false} axisLine={false} tick={{ fill: c.axis, fontSize: 11 }} tickFormatter={compact} width={44} />
              <Tooltip
                cursor={{ fill: resolved === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(11,21,41,0.04)' }}
                content={({ active, payload, label }) => active && payload?.length ? (
                  <div className="glass-strong rounded-xl px-3 py-2 text-xs shadow-lg">
                    <p className="font-medium mb-1">{label}</p>
                    {payload.map((p) => (
                      <p key={String(p.dataKey)} className="flex items-center gap-2 tabular-nums">
                        <span className="size-2 rounded-sm" style={{ background: p.color }} />
                        <span className="text-navy-500 dark:text-navy-300">{p.dataKey === 'income' ? 'Contributions' : 'Expenditure'}</span>
                        <span className="ml-auto font-medium">{money(Number(p.value))}</span>
                      </p>
                    ))}
                  </div>
                ) : null}
              />
              <Bar dataKey="income" fill={c.income} radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Bar dataKey="expenditure" fill={c.expenditure} radius={[4, 4, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

/** Horizontal category breakdown for reports (single series => no legend). */
export function BreakdownBars({ items, color }: { items: { category: string; total: number }[]; color: 'income' | 'expenditure' }) {
  const { resolved } = useTheme()
  const max = Math.max(1, ...items.map((i) => Number(i.total)))
  if (!items.length) return <p className="text-sm text-navy-500">No verified entries in this period.</p>
  return (
    <div className="space-y-2">
      {items.map((i) => (
        <div key={i.category} title={`${i.category}: ${money(i.total)}`}>
          <div className="flex justify-between text-xs mb-0.5"><span>{i.category}</span><span className="tabular-nums font-medium">{money(i.total)}</span></div>
          <div className="h-2 rounded-full bg-navy-900/5 dark:bg-white/10 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${(Number(i.total) / max) * 100}%`, background: SERIES[resolved][color] }} />
          </div>
        </div>
      ))}
    </div>
  )
}
