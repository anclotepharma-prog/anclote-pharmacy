'use client'

import { ArrowRight } from 'lucide-react'

type GtagWindow = Window & { gtag?: (...args: unknown[]) => void }

export default function Activ8ShopButton() {
  function trackClick() {
    const gtag = (window as GtagWindow).gtag
    if (typeof gtag === 'function') {
      gtag('event', 'activ8_shop_click')
    }
  }

  return (
    <a
      href="https://nutrirxlabs.com/products/activ-8?utm_source=anclotepharma.com&utm_medium=referral&utm_campaign=activ8_homepage"
      target="_blank"
      rel="noopener noreferrer"
      onClick={trackClick}
      className="btn-primary gap-2"
    >
      Shop ACTIV-8 <ArrowRight className="h-4 w-4" />
    </a>
  )
}
