/**
 * POST /api/relay
 *
 * Receives Turnkey webhook events and fans out to all configured signer URLs with a
 * staggered delay between each dispatch. This prevents a race condition in Turnkey's
 * consensus check where two approval votes for the same activity arrive within a few
 * milliseconds of each other, causing quorum to be missed even though all votes landed.
 *
 * Each request handler staggers its own dispatches independently, so concurrent
 * in-flight requests do not interfere with each other.
 *
 * Configure via env vars:
 *   SIGNER_URLS=https://signer-a.vercel.app/api/webhook,https://signer-b.vercel.app/api/webhook
 *   SIGNER_DELAY_MS=200   (default: 200ms delay between each signer dispatch)
 */
import { NextRequest, NextResponse } from 'next/server'

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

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

  const delayMs = Math.max(0, parseInt(process.env.SIGNER_DELAY_MS ?? '200', 10) || 200)

  console.log(
    `[relay] Fanning out activity ${body?.id} to ${urls.length} signer(s) with ${delayMs}ms stagger`
  )

  const dispatch = (url: string) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
      .then((r) => r.json())
      .then((data) => ({ url, ...data }))
      .catch((err) => ({ url, error: err?.message ?? 'fetch failed' }))

  // Kick off each signer request staggered by delayMs, but don't wait for each
  // response before starting the next timer — so total latency is (n-1)*delayMs,
  // not the sum of all response times.
  const promises = urls.map((url, i) =>
    delay(i * delayMs).then(() => dispatch(url))
  )

  const results = await Promise.allSettled(promises)
  const responses = results.map((r) => (r.status === 'fulfilled' ? r.value : r.reason))
  return NextResponse.json({ relayed: urls.length, responses })
}
