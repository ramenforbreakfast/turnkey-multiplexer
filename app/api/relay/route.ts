/**
 * POST /api/relay
 *
 * Receives Turnkey webhook events and fans out to all configured signer URLs in parallel.
 *
 * Configure signers via the SIGNER_URLS env var (comma-separated):
 *   SIGNER_URLS=https://signer-a.vercel.app/api/webhook,https://signer-b.vercel.app/api/webhook
 */
import { NextRequest, NextResponse } from 'next/server'

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  if (!body) {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const urls = (process.env.SIGNER_URLS ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean)

  if (urls.length === 0) {
    return NextResponse.json({ error: 'No SIGNER_URLS configured' }, { status: 500 })
  }

  console.log(`[relay] Fanning out activity ${body?.id} to ${urls.length} signer(s)`)

  const results = await Promise.allSettled(
    urls.map((url) =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
        .then((r) => r.json())
        .then((data) => ({ url, ...data }))
        .catch((err) => ({ url, error: err?.message ?? 'fetch failed' }))
    )
  )

  const responses = results.map((r) => (r.status === 'fulfilled' ? r.value : r.reason))
  return NextResponse.json({ relayed: urls.length, responses })
}
