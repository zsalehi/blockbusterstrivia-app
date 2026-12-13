import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { CtaBand } from "@/components/cta-band";
import { LegalBody, type LegalSection } from "@/components/legal-body";
import { ADMIN_CONTACT_EMAIL } from "@/lib/contact";

const adminLink = (
  <a href={`mailto:${ADMIN_CONTACT_EMAIL}`} className="text-primary hover:underline">
    {ADMIN_CONTACT_EMAIL}
  </a>
);

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms of Service for the BlockBusters Trivia Competition website, events, and services.",
};

const SECTIONS: LegalSection[] = [
  {
    title: "Eligibility",
    body: "Participants must be at least 18 years old, or accompanied by a parent or guardian if under 18.",
  },
  {
    title: "Event participation",
    body: "Participants agree to follow event rules and act respectfully toward hosts, staff, venues, and other participants. We reserve the right to remove any participant who engages in disruptive, unsafe, or offensive behavior, without refund.",
  },
  {
    title: "Registration & payments",
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>Registrations are subject to availability. We reserve the right to cancel or reschedule events.</li>
        <li>
          Some competitions ask each team to pay when registering. The team captain pays one amount for the whole team, in
          Canadian dollars, at or above the minimum shown. Each competition page says whether the payment is a{" "}
          <span className="font-medium text-foreground">donation</span> or an{" "}
          <span className="font-medium text-foreground">entry fee</span>, and where the money goes.
        </li>
        <li>
          Payments are processed by Square on its secure checkout page. We never see or store your full card number.
        </li>
        <li>
          After you register, your team&rsquo;s spot is held for 60 minutes while you pay. Your registration is complete, and
          teammates are invited, only once Square confirms the payment. If the hold runs out before you pay, the spot may go
          to another team.
        </li>
        <li>
          BlockBusters Trivia collects payments for every competition on this site, including competitions run by partner
          organizations, and passes the proceeds on to the organization or cause named on the competition page.
        </li>
        <li>
          Donations go to the cause described on the competition page. Unless that page says otherwise, we do not issue
          tax receipts for donations.
        </li>
      </ul>
    ),
  },
  {
    title: "Refunds",
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <span className="font-medium text-foreground">Donations are non-refundable.</span>
        </li>
        <li>
          <span className="font-medium text-foreground">Entry fees are refunded in full</span> if the competition is
          cancelled, or if an organizer removes your team, unless the team was removed for breaking event rules or for the
          conduct described under &ldquo;Event participation&rdquo;.
        </li>
        <li>
          Entry fees are not refunded if your team withdraws or doesn&rsquo;t attend.
        </li>
        <li>
          If an event is rescheduled, your registration carries over to the new date. For entry-fee competitions, if your
          team can&rsquo;t attend the new date, email {adminLink} before the new date and we&rsquo;ll refund your entry fee
          in full. Donations remain non-refundable.
        </li>
        <li>
          If a payment arrives after your team&rsquo;s spot is no longer available (for example, the competition filled up
          after your hold ran out, or the registration was cancelled), we will either confirm your spot or refund the
          payment in full, whether it was a donation or an entry fee.
        </li>
        <li>
          Teams can&rsquo;t withdraw themselves online once they have paid. Contact the competition organizer or email{" "}
          {adminLink}.
        </li>
        <li>
          Refunds are issued by BlockBusters Trivia to the original payment method through Square. Your card issuer may
          take 5&ndash;10 business days to show the refund.
        </li>
      </ul>
    ),
  },
  {
    title: "Intellectual property",
    body: "All content, branding, questions, formats, and materials are owned by BlockBusters Trivia and may not be copied or reused without permission.",
  },
  {
    title: "User content",
    body: "Submitting content to us (team names, photos, testimonials) grants us a non-exclusive, royalty-free license to use it for promotional and operational purposes.",
  },
  {
    title: "Limitation of liability",
    body: "To the maximum extent permitted by law, we are not liable for personal injury, property damage, lost items, technical failures, or event cancellations due to circumstances beyond our control.",
  },
  {
    title: "Indemnification",
    body: "You agree to indemnify and hold harmless BlockBusters Trivia from claims arising from your participation or violation of these Terms.",
  },
  {
    title: "Governing law",
    body: "These Terms are governed by the laws of Ontario, Canada.",
  },
  {
    title: "Contact",
    body: (
      <>
        Email{" "}
        <a href="mailto:info@blockbusterstrivia.com" className="text-primary hover:underline">
          info@blockbusterstrivia.com
        </a>
        .
      </>
    ),
  },
];

export default function TermsPage() {
  return (
    <>
      <PageHeader eyebrow="Legal" title="Terms of Service" />
      <LegalBody
        updated="December 12, 2026"
        intro={
          <p>
            These Terms of Service (&quot;Terms&quot;) govern your access to and use of the
            BlockBusters Trivia website, events, and services. By accessing our website or
            participating in a BlockBusters Trivia event, you agree to be bound by these Terms.
          </p>
        }
        sections={SECTIONS}
      />
      <CtaBand title="Sign up your team today." />
    </>
  );
}
