// Beranda: balance, chat-to-track, budget warnings, the assistant's note and the latest entries.
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { BUDGET_WARNING_PERCENT } from '@shared/constants'
import { formatRupiah } from '@shared/domain/money'
import { PageSpinner } from '@/components/ui/primitives'
import { QuickComposer } from '@/features/ai/quick-composer'
import { InsightCard } from '@/features/ai/insight-card'
import { TransactionItem } from '@/features/transactions/transaction-item'
import { api } from '@/lib/api'
import { useBootstrap } from '@/lib/bootstrap'
import type { ReportSummary } from '@/lib/types'

function greeting(): string {
  const h = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date()),
  )
  if (h < 11) return 'Selamat pagi'
  if (h < 15) return 'Selamat siang'
  if (h < 18) return 'Selamat sore'
  return 'Selamat malam'
}

export function BerandaPage() {
  const { data, isPending, isError } = useBootstrap()
  const summary = useQuery({
    queryKey: ['reports', 'summary', 'current'],
    queryFn: () => api.get<ReportSummary>('/reports/summary'),
  })

  if (isPending) return <PageSpinner />
  if (isError || !data) return <p className="text-sm text-clay">Gagal memuat data. Muat ulang halaman.</p>

  const warnings = (summary.data?.budgets ?? [])
    .filter((b) => b.percent >= BUDGET_WARNING_PERCENT)
    .sort((a, b) => b.percent - a.percent)

  return (
    <div className="space-y-7">
      <section aria-label="Saldo">
        <p className="text-sm text-muted">{greeting()}. Total saldo kamu</p>
        <p className="mt-1 font-display text-[2.5rem] font-semibold leading-none tracking-tight tabular-nums text-ink">
          {formatRupiah(data.totalBalance)}
        </p>
        <p className="mt-2 text-sm text-muted tabular-nums">
          Keluar hari ini <span className="font-medium text-clay">{formatRupiah(data.todayExpense)}</span>
          <span className="mx-1.5 text-line">|</span>
          bulan ini <span className="font-medium text-ink">{formatRupiah(data.monthExpense)}</span>
        </p>
      </section>

      <QuickComposer data={data} />

      {warnings.length > 0 ? (
        <section aria-label="Anggaran yang perlu dilihat">
          <h2 className="mb-2 font-display text-base font-semibold text-ink">Anggaran</h2>
          <ul className="space-y-2.5">
            {warnings.slice(0, 3).map((b) => (
              <li key={b.categoryId}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-ink">{b.name}</span>
                  <span className={`tabular-nums ${b.percent >= 100 ? 'text-clay' : 'text-ochre'}`}>
                    {formatRupiah(b.spent)} / {formatRupiah(b.limit)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-linen">
                  <div
                    className={`h-full rounded-full ${b.percent >= 100 ? 'bg-clay' : 'bg-ochre'}`}
                    style={{ width: `${Math.min(100, b.percent)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <InsightCard />

      <section aria-label="Transaksi terakhir">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-ink">Terakhir dicatat</h2>
          <Link to="/buku" className="flex items-center text-xs text-muted hover:text-ink">
            Semua <ChevronRight className="size-3.5" />
          </Link>
        </div>
        {data.recent.length === 0 ? (
          <p className="text-sm text-muted">Belum ada transaksi. Tulis yang pertama di kolom atas.</p>
        ) : (
          <ul className="space-y-1.5">
            {data.recent.map((tx) => (
              <TransactionItem key={tx.id} tx={tx} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
