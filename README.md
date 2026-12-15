# duit-tracker

Pencatat keuangan pribadi (buku kas) — single-user, mobile-first PWA.
Dibangun dengan **Cloudflare Workers + Hono + D1 (SQLite) + React (Vite) + Tailwind v4**.

Live: https://duit.warid.web.id

## Fitur (lihat `spec.md` untuk detail lengkap)

- 💰 Dompet (cash / bank / e-wallet / kartu), saldo dihitung dari transaksi + set-balance manual
- 💬 Catat cepat ala chat: "kopi 18rb, gojek 25rb pakai gopay" jadi beberapa transaksi sekaligus (juga lewat suara, atau foto struk)
- 🧠 Asisten AI: membaca kalimat & struk, plus saran bulanan dengan gaya Santai / Tegas / Bijak
- 🐷 Target tabungan dengan progres dan saran setoran per bulan
- ✍️ Catat manual pemasukan / pengeluaran / transfer, kategori & tag, catatan, tanggal
- 📊 Laporan bulanan: ringkasan, tren 6 bulan, breakdown kategori, export CSV
- 🔁 Transaksi berulang (harian/mingguan/bulanan/tahunan) dengan generate idempotent
- 🎯 Budget per kategori + peringatan saat mendekati/melewati batas
- 🔐 Login single-user (password di-hash bcrypt-like + pepper), rate limiting
- 📱 PWA: bisa di-install, tetap terbuka saat offline (data terakhir), transaksi offline dikirim otomatis saat online

## Stack

| Layer   | Teknologi                                      |
| ------- | ---------------------------------------------- |
| Runtime | Cloudflare Workers (`wrangler`)                |
| API     | Hono + Drizzle ORM + D1 (SQLite)               |
| Client  | React 19 + Vite + TanStack Query + Tailwind v4 |
| AI      | Workers AI (`@cf/google/gemma-4-26b-a4b-it`)   |
| Tests   | Vitest (unit test domain layer)                |
| CI/CD   | GitHub Actions → quality, build, deploy        |

## Development

```bash
pnpm install
pnpm dev          # vite dev server (worker + client, hot reload)
pnpm typecheck    # tsc -b
pnpm lint         # eslint
pnpm test         # vitest
pnpm build        # produksi (dist/)
```

Konfigurasi yang dibutuhkan:

- `wrangler.jsonc` → `database_id` D1 (sudah diisi: `duit-db`)
- Secret `PASSWORD_PEPPER` → `npx wrangler secret put PASSWORD_PEPPER`
- Migration D1 → dijalankan otomatis oleh CI saat deploy (`wrangler d1 migrations apply DB --remote`); lokal: `pnpm db:migrate:local`
- AI → binding `AI` (Workers AI) di `wrangler.jsonc`. **Tidak perlu API key.** Pemakaian masuk ke kuota gratis Workers AI akun Cloudflare (10.000 Neuron/hari); di atas itu ditagih per pemakaian hanya jika akun memakai paket Workers Paid. Kalau AI tidak tersedia atau kuota habis, aplikasi otomatis memakai parser & saran berbasis aturan, jadi tetap jalan.

## AI dan privasi

- Teks yang kamu ketik, foto struk, dan ringkasan angka bulanan dikirim ke Workers AI di akun Cloudflare yang sama dengan aplikasi. Tidak ada layanan pihak ketiga lain.
- Rate limit: 60 panggilan AI per pengguna per 15 menit.
- Data offline (jawaban API terakhir) disimpan di Cache Storage perangkat dan dihapus saat logout.

## Struktur

```
src/
  client/       # React SPA (Beranda, Buku, Catat, Target, Laporan, Dompet, Pengaturan)
  worker/       # Hono API (routes/, services/, db/schema.ts, middleware auth)
  shared/       # Domain murni: dates, money, recurrence, schemas (diverifikasi unit test)
migrations/     # SQL migrasi Drizzle untuk D1
.github/        # Workflow CI (quality+build pada PR, deploy pada push main)
spec.md         # Spesifikasi lengkap aplikasi
```

## Deployment

Push ke `main` → GitHub Actions otomatis: typecheck, lint, prettier, test, build, lalu `wrangler deploy`.
Branch preview tidak di-deploy; seluruh konfigurasi environment ada di repository ini.
