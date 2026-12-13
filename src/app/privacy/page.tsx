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
  title: "Privacy Notice",
  description: "How BlockBusters Trivia collects, uses, and protects your information.",
};

const SECTIONS: LegalSection[] = [
  {
    title: "Information we collect",
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <span className="font-medium text-foreground">Information you provide directly:</span>{" "}
          name, email, phone, date of birth, team and participant details, and any correspondence
          with us.
        </li>
        <li>
          <span className="font-medium text-foreground">Event and participation information:</span>{" "}
          attendance, scores and rankings, and team affiliation.
        </li>
        <li>
          <span className="font-medium text-foreground">Media and content:</span> event photos and
          video, plus user-generated material like team names or testimonials.
        </li>
        <li>
          <span className="font-medium text-foreground">Website and technical data:</span> IP
          address, device and browser information, and analytics gathered via cookies.
        </li>
        <li>
          <span className="font-medium text-foreground">Payment information:</span> when a
          competition requires payment, Square processes your card on its own checkout page. We
          never receive your full card number. We keep the amount, the payment status, Square&rsquo;s
          payment reference, the competition and team it was for, and the captain&rsquo;s email.
        </li>
      </ul>
    ),
  },
  {
    title: "Players under 18",
    body: (
      <>
        Team captains enter each player&rsquo;s name and date of birth so we can apply a
        competition&rsquo;s age rules. A player under 18 may be listed with a parent or
        guardian&rsquo;s email instead of their own; we email that parent or guardian to tell them
        the player was added. A parent or guardian can ask us to correct or remove a child&rsquo;s
        information at any time by emailing {adminLink}.
      </>
    ),
  },
  {
    title: "How we use your information",
    body: "We use your information to run our events and competitions, send updates and results, handle registration and payment, improve our website and offerings, market BlockBusters with your consent, and meet our legal obligations.",
  },
  {
    title: "Legal basis for processing (where applicable)",
    body: "Depending on your jurisdiction, we process your data based on your consent, performance of a contract for event participation, our legitimate business interests, or a legal obligation.",
  },
  {
    title: "Sharing your information",
    body: (
      <>
        <p>
          We share information with event partners and venues, the organization running a competition you enter, and the
          service providers that help us run this site, and may disclose it to regulators or legal authorities when
          compelled. We do not sell your personal data. Our main service providers are:
        </p>
        <ul className="mt-2 list-disc space-y-2 pl-5">
          <li>
            <span className="font-medium text-foreground">Square</span>, which processes payments.
          </li>
          <li>
            <span className="font-medium text-foreground">Cloudflare</span>, which delivers and protects this website. Its
            Turnstile check on our login page looks at technical signals from your browser and device to tell people
            apart from bots.
          </li>
          <li>
            <span className="font-medium text-foreground">Google Workspace</span>, which sends our emails, such as login
            links, invitations and receipts.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: "Cookies & tracking technologies",
    body: "We use a cookie to keep you logged in. Cloudflare Turnstile may use cookies or similar technologies to tell people apart from bots. We don't use advertising cookies. You can manage cookies through your browser settings, but logging in won't work without them.",
  },
  {
    title: "Data retention",
    body: "We keep your data only as long as needed for the purposes described in this notice, or as required by law. Payment records are kept for as long as our financial record-keeping obligations require, even if your account is deleted.",
  },
  {
    title: "Your rights",
    body: (
      <>
        Depending on your location, you may have the right to access, correct, or delete your data,
        withdraw consent, or object to certain processing. To exercise these rights, including
        deleting your account, email {adminLink}.
      </>
    ),
  },
  {
    title: "Security",
    body: "We maintain reasonable administrative, technical, and physical safeguards to protect your information.",
  },
  {
    title: "Contact us",
    body: (
      <>
        Questions about this notice? Email{" "}
        <a href="mailto:info@blockbusterstrivia.com" className="text-primary hover:underline">
          info@blockbusterstrivia.com
        </a>
        .
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <>
      <PageHeader eyebrow="Legal" title="Privacy Notice" />
      <LegalBody
        updated="December 12, 2026"
        intro={
          <p>
            BlockBusters Trivia respects your privacy. This notice explains how we collect, use,
            disclose, and protect your information across our website, events, and competitions.
          </p>
        }
        sections={SECTIONS}
      />
      <CtaBand title="Sign up your team today." />
    </>
  );
}
