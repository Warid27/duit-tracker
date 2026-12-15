// Monthly insight in the voice the user picks. Falls back to rule-based text.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { INSIGHT_TONES, INSIGHT_TONE_LABELS, type InsightTone } from '@shared/domain/insight'
import { api } from '@/lib/api'
import type { InsightResult } from '@/lib/types'

const TONE_KEY = 'duit.insightTone'

function readTone(): InsightTone {
  const v = localStorage.getItem(TONE_KEY)
  return v === 'tegas' || v === 'bijak' ? v : 'santai'
}

export function InsightCard() {
  const [tone, setTone] = useState<InsightTone>(readTone)
  const q = useQuery({
    queryKey: ['insight', tone],
    queryFn: () => api.get<InsightResult>(`/ai/insight?tone=${tone}`),
    staleTime: 60 * 60 * 1000,
    retry: false,
  })

  return (
    <section aria-label="Saran bulan ini">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold text-ink">Kata asisten</h2>
        <div className="flex gap-1" role="radiogroup" aria-label="Gaya bicara">
          {INSIGHT_TONES.map((t) => (
            <button
              key={t}
              role="radio"
              aria-checked={tone === t}
              onClick={() => {
                setTone(t)
                localStorage.setItem(TONE_KEY, t)
              }}
              className={`rounded-full px-2.5 py-1 text-xs transition-colors ${
                tone === t ? 'bg-ink text-surface' : 'text-muted hover:bg-linen hover:text-ink'
              }`}
            >
              {INSIGHT_TONE_LABELS[t]}
            </button>
          ))}
        </div>
      </div>
      {q.isPending ? (
        <div className="space-y-2" aria-label="Memuat saran">
          <div className="h-3.5 w-11/12 animate-pulse rounded bg-linen" />
          <div className="h-3.5 w-8/12 animate-pulse rounded bg-linen" />
        </div>
      ) : q.isError ? (
        <p className="text-sm text-muted">Saran belum bisa dimuat. Coba lagi saat online.</p>
      ) : (
        <div className="flex items-start gap-2">
          <p className="flex-1 font-display text-[17px] leading-relaxed text-ink-soft">{q.data.text}</p>
          <button
            onClick={() => void q.refetch()}
            aria-label="Minta saran baru"
            disabled={q.isFetching}
            className="rounded-lg p-1.5 text-muted hover:bg-linen hover:text-ink disabled:opacity-40"
          >
            <RefreshCw className={`size-4 ${q.isFetching ? 'animate-spin' : ''}`} />
          </button>
        </div>
      )}
    </section>
  )
}
