import { NextResponse } from 'next/server'
import Stripe from 'stripe'

// Stripe webhook: on checkout.session.completed, notify the pharmacy of the
// paid Tarpon Springs booking. Booking details ride in the Checkout Session
// metadata (set in app/api/stripe/checkout/route.ts), so notification does not
// depend on the customer sending the old mailto: booking request.
//
// Email is sent via Resend only when RESEND_API_KEY and
// BOOKING_NOTIFICATION_EMAIL are set; otherwise the booking is logged in a
// structured form. Until an email provider is configured, Stripe's own
// dashboard / email payment notifications are the interim notification path.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function sendBookingEmail(session: Stripe.Checkout.Session) {
  const apiKey = process.env.RESEND_API_KEY
  const to = process.env.BOOKING_NOTIFICATION_EMAIL
  if (!apiKey || !to) return false

  const m = session.metadata ?? {}
  const amount =
    session.amount_total != null
      ? `$${(session.amount_total / 100).toFixed(2)} ${(session.currency ?? 'usd').toUpperCase()}`
      : 'unknown amount'
  const lines = [
    'Paid LiveScan booking (Stripe)',
    '',
    `Location: ${m.location || 'Tarpon Springs'}`,
    `Product: ${m.product || ''}`,
    `Service category: ${m.service_category || ''}`,
    `ORI code: ${m.ori_code || 'Please confirm'}`,
    `Specific service: ${m.ori_title || ''}`,
    `Preferred date: ${m.preferred_date || 'Flexible'}`,
    `Preferred time: ${m.preferred_time || 'Flexible'}`,
    '',
    `Name: ${m.customer_name || ''}`,
    `Email: ${session.customer_details?.email || session.customer_email || ''}`,
    `Phone: ${m.customer_phone || ''}`,
    `Paid: ${amount}`,
    `Stripe session: ${session.id}`,
    '',
    `Notes: ${m.notes || 'None'}`,
  ]

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.BOOKING_NOTIFICATION_FROM || 'Anclote Pharmacy <onboarding@resend.dev>',
      to: [to],
      subject: `Paid LiveScan booking - ${m.ori_code || m.product || 'Tarpon Springs'}`,
      text: lines.join('\n'),
    }),
  })

  if (!response.ok) {
    throw new Error(`Resend responded ${response.status}: ${await response.text()}`)
  }
  return true
}

export async function POST(request: Request) {
  const secretKey = process.env.STRIPE_SECRET_KEY
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secretKey || !webhookSecret) {
    console.error(
      JSON.stringify({
        event: 'stripe_webhook_config_error',
        missing: [
          ...(!secretKey ? ['STRIPE_SECRET_KEY'] : []),
          ...(!webhookSecret ? ['STRIPE_WEBHOOK_SECRET'] : []),
        ],
      }),
    )
    return NextResponse.json({ error: 'Stripe webhook is not configured.' }, { status: 500 })
  }

  const signature = request.headers.get('stripe-signature')
  if (!signature) {
    return NextResponse.json({ error: 'Missing stripe-signature header.' }, { status: 400 })
  }

  // Signature verification needs the raw, unparsed body.
  const rawBody = await request.text()
  const stripe = new Stripe(secretKey)

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret)
  } catch (error) {
    return NextResponse.json(
      { error: `Webhook signature verification failed: ${String(error instanceof Error ? error.message : error)}` },
      { status: 400 },
    )
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session
    let emailed = false
    try {
      emailed = await sendBookingEmail(session)
    } catch (error) {
      // Never fail the webhook because email failed; Stripe would retry and
      // the payment itself is already recorded.
      console.error(
        JSON.stringify({
          event: 'stripe_booking_email_failed',
          session_id: session.id,
          error: String(error instanceof Error ? error.message : error),
        }),
      )
    }
    console.log(
      JSON.stringify({
        event: 'stripe_checkout_completed',
        session_id: session.id,
        amount_total: session.amount_total,
        currency: session.currency,
        customer_email: session.customer_details?.email || session.customer_email,
        metadata: session.metadata,
        notification_emailed: emailed,
      }),
    )
  }

  return NextResponse.json({ received: true })
}
