import { NextResponse } from 'next/server'
import Stripe from 'stripe'

// Stripe Checkout for Tarpon Springs LiveScan bookings only.
// Tampa bookings keep using Helcim (see app/api/helcim/initialize/route.ts);
// the location check below is enforced server-side so it cannot be bypassed
// from the browser.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TARPON_SPRINGS = 'Tarpon Springs'

// Product keys the booking flow may request. The actual Stripe price IDs come
// from env vars only (no hardcoded fallbacks): sandbox price IDs paired with a
// live secret key would fail at checkout, and silently falling back to test
// prices in production would be worse than a clear config error.
const PRICE_ENV_VARS = {
  with_photo: 'STRIPE_PRICE_WITH_PHOTO',
  without_photo: 'STRIPE_PRICE_WITHOUT_PHOTO',
} as const

type ProductKey = keyof typeof PRICE_ENV_VARS

function isProductKey(value: unknown): value is ProductKey {
  return typeof value === 'string' && value in PRICE_ENV_VARS
}

// Stripe metadata values are capped at 500 characters.
function meta(value: unknown): string {
  return String(value ?? '').slice(0, 500)
}

// Stripe paused payouts (Dec 2026), so both locations pay through Helcim.
// The booking page no longer offers Stripe, but a customer with an old page
// open could still call this route — reject server-side too. Flip back to
// true (with STRIPE_ENABLED in SuncoastLiveScanPortal) once Stripe approves.
const STRIPE_ENABLED = false

export async function POST(request: Request) {
  if (!STRIPE_ENABLED) {
    return NextResponse.json(
      {
        error:
          'Online payment has moved. Please refresh the page and pay through the updated checkout, or call the pharmacy at 727-944-5800.',
      },
      { status: 503 },
    )
  }

  try {
    const body = await request.json().catch(() => ({}))

    if (body.location !== TARPON_SPRINGS) {
      return NextResponse.json(
        { error: 'Stripe payment is only available for the Tarpon Springs location.' },
        { status: 400 },
      )
    }

    const product: unknown = body.product
    if (!isProductKey(product)) {
      return NextResponse.json(
        { error: 'Invalid product. Expected one of: with_photo, without_photo.' },
        { status: 400 },
      )
    }

    const email = typeof body.email === 'string' ? body.email.trim() : ''
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Invalid email address.' }, { status: 400 })
    }

    const secretKey = process.env.STRIPE_SECRET_KEY
    const priceEnvVar = PRICE_ENV_VARS[product]
    const priceId = process.env[priceEnvVar]

    const missing = [
      ...(!secretKey ? ['STRIPE_SECRET_KEY'] : []),
      ...(!priceId ? [priceEnvVar] : []),
    ]
    if (missing.length > 0) {
      return NextResponse.json(
        { error: `Stripe is not configured on the server. Missing: ${missing.join(', ')}` },
        { status: 500 },
      )
    }

    const stripe = new Stripe(secretKey as string)
    const origin = new URL(request.url).origin

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ price: priceId as string, quantity: 1 }],
      ...(email ? { customer_email: email } : {}),
      success_url: `${origin}/livescan?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/livescan?payment=cancelled`,
      metadata: {
        location: meta(body.location),
        product,
        service_category: meta(body.serviceCategory),
        ori_code: meta(body.oriCode),
        ori_title: meta(body.oriTitle),
        customer_name: meta(body.name),
        customer_phone: meta(body.phone),
        preferred_date: meta(body.preferredDate),
        preferred_time: meta(body.preferredTime),
        notes: meta(body.notes),
      },
    })

    if (!session.url) {
      return NextResponse.json(
        { error: 'Stripe did not return a checkout URL. Please try again.' },
        { status: 502 },
      )
    }

    return NextResponse.json({ url: session.url })
  } catch (error) {
    return NextResponse.json(
      { error: String(error instanceof Error ? error.message : error) },
      { status: 500 },
    )
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    message: 'POST to create a Stripe Checkout session (Tarpon Springs only).',
  })
}
