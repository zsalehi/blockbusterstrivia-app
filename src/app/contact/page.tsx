import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { ContactForm } from './contact-form'

export const metadata: Metadata = {
  title: 'Contact us',
  description: 'Send the BlockBusters Trivia team a message.',
}
// Reads the Turnstile key at runtime, so no build-time setting is needed.
export const dynamic = 'force-dynamic'

export default function ContactPage() {
  return (
    <>
      <PageHeader eyebrow="Contact" title="Get in touch" lead="Questions about a competition, your team or anything else? Send us a message and we’ll reply by email." />
      <section className="mx-auto max-w-2xl px-4 py-16 lg:py-20">
        <ContactForm turnstileSiteKey={process.env.TURNSTILE_SITE_KEY || undefined} />
        <p className="mt-6 text-sm text-muted-foreground">
          New to BlockBusters? <Link href="/how-to-play" className="text-primary hover:underline">See how to play</Link>, or check the{' '}
          <Link href="/#faq" className="text-primary hover:underline">FAQ</Link>.
        </p>
      </section>
    </>
  )
}
