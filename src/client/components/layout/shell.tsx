// App shell: header (wordmark, sync state, install, wallet/settings links) and bottom nav.
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import {
  BookText,
  ChartColumn,
  CloudOff,
  Download,
  House,
  LogOut,
  PiggyBank,
  Plus,
  Settings,
  Wallet,
} from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useApp } from '@/lib/app-context'
import { clearOutbox, flushOutbox, readOutbox, subscribeOutbox } from '@/lib/outbox'
import { clearApiCache, useInstall, useOnline } from '@/lib/pwa'

const tabs = [
  { to: '/', label: 'Beranda', icon: House, end: true },
  { to: '/buku', label: 'Buku', icon: BookText, end: false },
  { to: '/catat', label: 'Catat', icon: Plus, end: false, primary: true },
  { to: '/target', label: 'Target', icon: PiggyBank, end: false },
  { to: '/laporan', label: 'Laporan', icon: ChartColumn, end: false },
]

function usePendingCount(): number {
  const [n, setN] = useState(() => readOutbox().length)
  useEffect(() => subscribeOutbox((items) => setN(items.length)), [])
  return n
}

export function Shell() {
  const { setUser, pushToast } = useApp()
  const queryClient = useQueryClient()
  const online = useOnline()
  const pending = usePendingCount()
  const { canPrompt, installed, install } = useInstall()

  // Send transactions written offline as soon as we are back online.
  useEffect(() => {
    if (!online || pending === 0) return
    void flushOutbox().then(({ sent, failed }) => {
      if (sent) pushToast('success', `${sent} transaksi offline terkirim.`)
      if (failed) pushToast('error', `${failed} transaksi offline ditolak server dan dibuang.`)
      if (sent || failed) void queryClient.invalidateQueries()
    })
  }, [online, pending, pushToast, queryClient])

  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: () => {
      clearApiCache()
      clearOutbox()
      queryClient.clear()
      setUser(null)
      pushToast('info', 'Berhasil keluar.')
    },
  })

  const iconBtn =
    'flex size-10 items-center justify-center rounded-xl text-muted hover:bg-linen hover:text-ink'

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col">
      <header className="pt-safe sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
        <div className="flex items-center gap-1 px-4 py-2">
          <Link to="/" className="mr-auto font-display text-[22px] font-semibold tracking-tight text-ink">
            duit<span className="text-pine">.</span>
          </Link>
          {!online || pending > 0 ? (
            <span className="mr-1 flex items-center gap-1 rounded-full bg-linen px-2.5 py-1 text-xs text-ink-soft">
              <CloudOff className="size-3.5" />
              {online ? `Mengirim ${pending}` : pending ? `Offline · ${pending} antre` : 'Offline'}
            </span>
          ) : null}
          {canPrompt && !installed ? (
            <button onClick={() => void install()} className={iconBtn} aria-label="Pasang aplikasi">
              <Download className="size-5" />
            </button>
          ) : null}
          <NavLink to="/dompet" className={iconBtn} aria-label="Dompet">
            <Wallet className="size-5" />
          </NavLink>
          <NavLink to="/pengaturan" className={iconBtn} aria-label="Pengaturan">
            <Settings className="size-5" />
          </NavLink>
          <button onClick={() => logout.mutate()} aria-label="Keluar" className={iconBtn}>
            <LogOut className="size-5" />
          </button>
        </div>
      </header>

      <main className="flex-1 px-4 pb-28 pt-5">
        <Outlet />
      </main>

      <nav
        aria-label="Navigasi utama"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-3xl border-t border-line bg-surface/95 backdrop-blur"
      >
        <div className="flex items-end">
          {tabs.map((t) =>
            t.primary ? (
              <NavLink
                key={t.to}
                to={t.to}
                className="flex flex-1 flex-col items-center pb-1.5"
                aria-label="Catat manual"
              >
                <span className="-mt-4 flex size-13 items-center justify-center rounded-2xl bg-pine text-surface shadow-md shadow-pine/25">
                  <t.icon className="size-6" />
                </span>
                <span className="mt-0.5 text-[11px] text-muted">{t.label}</span>
              </NavLink>
            ) : (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  `flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px] transition-colors ${
                    isActive ? 'font-medium text-pine' : 'text-muted hover:text-ink'
                  }`
                }
              >
                <t.icon className="size-5" />
                {t.label}
              </NavLink>
            ),
          )}
        </div>
      </nav>
    </div>
  )
}
