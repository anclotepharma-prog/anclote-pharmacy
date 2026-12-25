import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'

// Auto-generated booking confirmation emails for Helcim LiveScan payments.
//
// After HelcimPay reports SUCCESS in the browser, the booking flow posts the
// transaction ID + booking details here. The payment is verified server-side
// against the Helcim API (approved status, expected amount) before any email
// is sent, so a forged "paid" claim from the browser cannot trigger a
// confirmation. Then two emails go out from the pharmacy Gmail account:
//   1. Customer: booking confirmation + paid invoice.
//   2. Pharmacy: new paid booking details.
//
// Email sends via Gmail SMTP with an app password (env vars below). When the
// env vars are unset, this returns { emailed: false } and the booking flow
// falls back to the old click-to-email step.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const EXPECTED_AMOUNTS = [98, 124]

function clean(value: unknown, max = 200): string {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, max)
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))

  const transactionId = clean(body.transactionId, 64)
  const email = clean(body.email)
  const name = clean(body.name)
  const phone = clean(body.phone, 40)
  const location = clean(body.location, 60)
  const service = clean(body.service)
  const oriCode = clean(body.oriCode, 40)
  const preferredDate = clean(body.preferredDate, 60)
  const preferredTime = clean(body.preferredTime, 40)
  const notes = clean(body.notes, 500)

  if (!transactionId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'Missing transaction or email.' }, { status: 400 })
  }

  const helcimToken = process.env.HELCIM_API_TOKEN
  const smtpUser = process.env.BOOKING_EMAIL_USER
  const smtpPass = process.env.BOOKING_EMAIL_APP_PASSWORD
  if (!helcimToken || !smtpUser || !smtpPass) {
    // Not configured yet: tell the client to use the manual fallback.
    return NextResponse.json({ emailed: false, reason: 'not_configured' })
  }

  // Verify the payment with Helcim before confirming anything.
  let amount = 0
  try {
    const res = await fetch(
      `https://api.helcim.com/v2/card-transactions/${encodeURIComponent(transactionId)}`,
      {
        headers: { accept: 'application/json', 'api-token': helcimToken },
      },
    )
    if (!res.ok) {
      return NextResponse.json({ emailed: false, reason: 'verify_failed' })
    }
    const txn = await res.json().catch(() => null)
    const status = String(txn?.status ?? '').toUpperCase()
    amount = Number(txn?.amount ?? 0)
    if (!status.startsWith('APPROV') || !EXPECTED_AMOUNTS.includes(amount)) {
      return NextResponse.json({ emailed: false, reason: 'verify_failed' })
    }
  } catch {
    return NextResponse.json({ emailed: false, reason: 'verify_failed' })
  }

  const amountLabel = `$${amount.toFixed(2)}`
  const isTampa = /tampa/i.test(location)
  const locationBlock = isTampa
    ? [
        'Suncoast LiveScan — North Tampa',
        '2901 W Busch Blvd Unit 206, Tampa, FL 33618',
        '813-618-5227',
      ]
    : [
        'Anclote Pharmacy',
        '1933 N Pinellas Ave, Tarpon Springs, FL 34689',
        '727-944-5800',
      ]
  const slot = [preferredDate, preferredTime].filter(Boolean).join(' at ')
  const details = [
    `Name: ${name || '—'}`,
    `Service: ${service || 'LiveScan fingerprinting'}`,
    oriCode ? `ORI: ${oriCode}` : null,
    `Location: ${location || '—'}`,
    slot ? `Preferred appointment: ${slot}` : null,
    `Amount paid: ${amountLabel} USD`,
    `Transaction ID: ${transactionId}`,
  ]
    .filter(Boolean)
    .join('\n')

  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: smtpUser, pass: smtpPass },
  })

  const from = `Anclote Pharmacy <${smtpUser}>`

  try {
    await transporter.sendMail({
      from,
      to: email,
      subject: `Fingerprinting booking confirmed — paid ${amountLabel} | Anclote Pharmacy`,
      text: [
        `Hi ${name.split(' ')[0] || 'there'},`,
        '',
        'Your fingerprinting booking is confirmed and paid. This email is your paid invoice.',
        '',
        details,
        '',
        'Please bring a valid government-issued photo ID and your ORI number or agency paperwork.',
        '',
        ...locationBlock,
        '',
        'Need to reschedule or have a question? Just reply to this email or call us.',
      ].join('\n'),
    })

    await transporter.sendMail({
      from,
      to: smtpUser,
      replyTo: email,
      subject: `New paid fingerprinting booking + invoice copy — ${name || email} — ${amountLabel}`,
      text: [
        'A customer just paid online for fingerprinting. Confirmation + paid invoice email was sent to the customer automatically; this is your copy with the full booking details.',
        'Balance due: $0.00 (paid in full online)',
        '',
        details,
        `Email: ${email}`,
        phone ? `Phone: ${phone}` : null,
        notes ? `Notes: ${notes}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
    })
  } catch (error) {
    console.error('Booking confirmation email failed', error)
    return NextResponse.json({ emailed: false, reason: 'send_failed' })
  }

  return NextResponse.json({ emailed: true })
}
