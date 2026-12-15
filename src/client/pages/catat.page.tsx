// Catat: the full manual form (transfer, tags, any date). Quick entry lives on Beranda.
import { useNavigate } from 'react-router'
import { PageSpinner } from '@/components/ui/primitives'
import { TransactionForm } from '@/features/transactions/transaction-form'
import { useBootstrap } from '@/lib/bootstrap'

export function CatatPage() {
  const { data, isPending, isError } = useBootstrap()
  const navigate = useNavigate()

  if (isPending) return <PageSpinner />
  if (isError || !data) return <p className="text-sm text-clay">Gagal memuat data. Muat ulang halaman.</p>

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold text-ink">Catat manual</h1>
      <TransactionForm data={data} timezone="Asia/Jakarta" onDone={() => void navigate('/')} />
    </div>
  )
}
