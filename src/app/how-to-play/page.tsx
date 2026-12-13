import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { CtaBand } from '@/components/cta-band'
import { ADMIN_CONTACT_EMAIL } from '@/lib/contact'
import { ANSWER_SECONDS } from '@/lib/demo-game'
import { HOLD_MINUTES } from '@/lib/payment-rules'
import { DemoGame } from './demo-game'

export const metadata: Metadata = {
  title: 'How to play',
  description: 'Learn how BlockBusters Trivia works: try a block against the computer, read the rules, and see how to get your team from sign-up to game day.',
}

const RULES: { title: string; body: React.ReactNode }[] = [
  {
    title: 'The goal',
    body: 'Build a connected path of your colour across the board by answering questions correctly. The first team to join its sides of the board wins the game. Boards are 3 by 3 or 5 by 5, depending on the competition.',
  },
  {
    title: 'Buzzing in',
    body: 'Each team has a buzzer. The first team to buzz gets to answer. Wait for the host to name the team that buzzed first before you answer. If you buzz while the host is still reading, the host stops and won’t repeat the question (unless it goes to a steal).',
  },
  {
    title: `${ANSWER_SECONDS} seconds to answer`,
    body: `Once your team is named, you have ${ANSWER_SECONDS} seconds to give your answer. Running out of time counts as a miss.`,
  },
  {
    title: 'Steals and neutral blocks',
    body: 'A wrong answer, or running out of time, gives the other team one chance to answer and take the block. That’s a steal. If neither team gets it right, the block stays neutral and can be picked again.',
  },
  {
    title: 'When time runs out',
    body: 'Most competitions put a time limit on each game (8 minutes last year). If nobody has completed a path when time is up, the team closest to completing theirs wins. A tie is decided by a one-question sudden death. Check your competition’s page for its exact limit.',
  },
]

const TIPS = [
  'Choose one spokesperson to give your team’s final answer, and one buzzer person.',
  'No phones, tablets, books or other aids during play.',
  'Keep it sporting. Players or audience members who aren’t can be removed at the host’s discretion.',
  'Save concerns and disputes for after the competition. Decisions on the night are final.',
]

const JOURNEY: { title: string; body: React.ReactNode }[] = [
  {
    title: 'Log in with your email',
    body: 'No password: we email you a login link. Everyone on a team logs in with their own email to accept their spot.',
  },
  {
    title: 'The captain registers the team',
    body: 'Pick a competition, name your team and add your players. Each competition sets its own age rules, so you’ll be asked for each player’s date of birth. Players under 18 can be listed with a parent or guardian’s email instead of their own.',
  },
  {
    title: 'Pay, if the competition asks',
    body: (
      <>
        Some competitions ask each team for a donation or an entry fee. Your spot is held for {HOLD_MINUTES} minutes while the captain
        pays on Square&rsquo;s secure checkout page. See the{' '}
        <Link href="/terms#refunds" className="text-primary hover:underline">refund policy</Link>.
      </>
    ),
  },
  {
    title: 'Teammates accept their invites',
    body: 'Each player gets an email invite to join the team. Parents or guardians listed for a child get a short notice instead, and there’s nothing for them to do.',
  },
  {
    title: 'Get ready',
    body: 'Captains can change the roster on the team page until registration closes. After that, the roster is locked, even if a player can’t make it. Check the competition page for the venue, date and its format and rules.',
  },
  {
    title: 'Game day',
    body: 'Match schedules are shared before the event and can’t be changed for personal requests, so be ready at your scheduled time.',
  },
]

export default function HowToPlayPage() {
  return (
    <>
      <PageHeader
        eyebrow="How to play"
        title="Four players. One board. Every answer starts with the letter."
        lead="Try a block against the computer, then read the rules and how to get your team from sign-up to game day."
      />

      <section className="mx-auto max-w-6xl px-4 py-16 lg:py-20" aria-labelledby="try-heading">
        <h2 id="try-heading" className="font-brand text-2xl sm:text-3xl">Try a block</h2>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          This is one block from a real game, played against the computer. Real boards, questions and timings are set for each competition.
        </p>
        <div className="mt-8">
          <DemoGame />
        </div>
      </section>

      <section className="border-y border-border bg-card/40">
        <div className="mx-auto grid max-w-6xl gap-12 px-4 py-16 lg:grid-cols-[1.4fr_1fr] lg:py-20">
          <div>
            <h2 className="font-brand text-2xl sm:text-3xl">The rules</h2>
            <dl className="mt-8 space-y-7">
              {RULES.map((rule) => (
                <div key={rule.title}>
                  <dt className="text-xl font-semibold">{rule.title}</dt>
                  <dd className="mt-1.5 text-muted-foreground">{rule.body}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="space-y-6">
            <div className="rounded-xl border bg-card p-6">
              <h3 className="text-lg font-semibold">Good to know</h3>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
                {TIPS.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-brand-yellow/40 bg-brand-yellow/5 p-6">
              <h3 className="text-lg font-semibold">Every competition is different</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                Format, tiers and age groups, pools and rounds, the time limit and tiebreakers are set by each competition. You&rsquo;ll
                find them in the <span className="font-medium text-foreground">Format &amp; rules</span> section of the competition&rsquo;s
                page.
              </p>
              <Link href="/competitions" className="mt-3 inline-block text-sm font-medium text-primary hover:underline">
                Browse competitions &rarr;
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-4 py-16 lg:py-20" aria-labelledby="journey-heading">
        <h2 id="journey-heading" className="font-brand text-2xl sm:text-3xl">From sign-up to game day</h2>
        <ol className="mt-8 space-y-7">
          {JOURNEY.map((step, i) => (
            <li key={step.title} className="flex gap-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 font-display text-lg text-primary" aria-hidden>
                {i + 1}
              </span>
              <div>
                <h3 className="text-xl font-semibold">{step.title}</h3>
                <p className="mt-1 text-muted-foreground">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-10 text-sm text-muted-foreground">
          Still have questions? See the <Link href="/#faq" className="text-primary hover:underline">FAQ</Link> or email{' '}
          <a href={`mailto:${ADMIN_CONTACT_EMAIL}`} className="text-primary hover:underline">{ADMIN_CONTACT_EMAIL}</a>.
        </p>
      </section>

      <CtaBand title="Ready to play? Sign up your team." />
    </>
  )
}
