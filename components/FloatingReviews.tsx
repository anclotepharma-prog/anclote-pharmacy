'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Star, X } from 'lucide-react'
import { GOOGLE_REVIEW_URL, RATING, REVIEW_COUNT, featuredReviews } from './reviews-data'

const DISMISS_KEY = 'anclote-floating-reviews-dismissed-at'
const DISMISS_DAYS = 7
const SHOW_DELAY_MS = 12000
const ROTATE_MS = 6000

type GtagWindow = Window & { gtag?: (...args: unknown[]) => void }

function trackEvent(eventName: string) {
  if (typeof window === 'undefined') return
  const gtag = (window as GtagWindow).gtag
  if (typeof gtag === 'function') {
    gtag('event', eventName)
  }
}

export default function FloatingReviews() {
  const pathname = usePathname()
  const [visible, setVisible] = useState(false)
  const [index, setIndex] = useState(0)
  const [fading, setFading] = useState(false)
  const pausedRef = useRef(false)

  useEffect(() => {
    try {
      const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || 0)
      if (dismissedAt && Date.now() - dismissedAt < DISMISS_DAYS * 24 * 60 * 60 * 1000) {
        return
      }
    } catch {
      /* storage unavailable — show the card */
    }
    const t = setTimeout(() => setVisible(true), SHOW_DELAY_MS)
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    if (!visible) return
    const id = setInterval(() => {
      if (pausedRef.current) return
      setFading(true)
      setTimeout(() => {
        setIndex((i) => (i + 1) % featuredReviews.length)
        setFading(false)
      }, 300)
    }, ROTATE_MS)
    return () => clearInterval(id)
  }, [visible])

  // Keep the booking/checkout page clear of distractions.
  if (!visible || pathname?.startsWith('/livescan')) return null

  const review = featuredReviews[index]

  function close() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()))
    } catch {
      /* storage unavailable — card simply shows again next visit */
    }
    setVisible(false)
  }

  return (
    <div
      className="fixed bottom-4 left-4 right-4 z-40 sm:right-auto sm:w-[340px]"
      role="complementary"
      aria-label="Patient reviews"
      onMouseEnter={() => {
        pausedRef.current = true
      }}
      onMouseLeave={() => {
        pausedRef.current = false
      }}
    >
      <div className="relative rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl">
        <button
          onClick={close}
          aria-label="Dismiss reviews"
          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
        <div className="flex items-center gap-2 pr-6">
          <div className="flex gap-0.5" aria-label={`${RATING} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((i) => (
              <Star key={i} className="h-4 w-4 fill-amber-400 text-amber-400" />
            ))}
          </div>
          <p className="text-sm font-semibold text-slate-950">
            {RATING.toFixed(1)} · {REVIEW_COUNT} Google reviews
          </p>
        </div>
        <div className={`transition-opacity duration-300 ${fading ? 'opacity-0' : 'opacity-100'}`}>
          <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-700">
            &ldquo;{review.text}&rdquo;
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-950">
            {review.name}
            <span className="ml-2 font-normal text-slate-500">via Google</span>
          </p>
        </div>
        <div className="mt-3 flex items-center gap-4">
          <Link
            href="/reviews"
            onClick={() => trackEvent('floating_review_click')}
            className="text-sm font-semibold text-primary-600 hover:underline"
          >
            Read all reviews
          </Link>
          <a
            href={GOOGLE_REVIEW_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackEvent('floating_write_review_click')}
            className="text-sm font-semibold text-primary-600 hover:underline"
          >
            Write a review
          </a>
        </div>
      </div>
    </div>
  )
}
