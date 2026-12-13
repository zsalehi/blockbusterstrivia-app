import { betterAuth } from "better-auth"
import { captcha, magicLink } from "better-auth/plugins"
import { nextCookies } from "better-auth/next-js"
import { APIError } from "better-auth/api"
import { pool, queryOne } from "./db"
import { emailLayout, sendEmail } from "./email"
import { siteUrl } from "./site-url"

// Abuse limits on login emails, set far above what a person does.
const LINKS_PER_EMAIL = 5 // per 10 minutes, per address (can't be dodged by switching networks)
const LOGIN_REQUESTS_PER_IP = 10 // per 10 minutes, per visitor IP

async function recentLinksFor(email: string): Promise<number> {
  // Each requested link is a verification row holding JSON like {"type":"magic-link","email":"..."}.
  // Used links are deleted, so this counts links requested but not yet used.
  const needle = `"email":${JSON.stringify(email.trim().toLowerCase())}`
  const row = await queryOne<{ n: number }>(
    `select count(*)::int n from verification
      where strpos(value, '"type":"magic-link"') > 0 and strpos(lower(value), $1) > 0
        and "createdAt" > now() - interval '10 minutes'`,
    [needle]
  )
  return row?.n ?? 0
}

export const auth = betterAuth({
  baseURL: siteUrl,
  secret: process.env.BETTER_AUTH_SECRET,
  database: pool,
  session: { expiresIn: 60 * 60 * 24 * 15, updateAge: 60 * 60 * 24 },
  // The site sits behind Cloudflare, which puts the real visitor IP in cf-connecting-ip.
  advanced: { database: { generateId: "uuid" }, ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] } },
  rateLimit: {
    enabled: process.env.NODE_ENV === "production",
    customRules: { "/sign-in/magic-link": { window: 600, max: LOGIN_REQUESTS_PER_IP } },
  },
  plugins: [
    magicLink({
      expiresIn: 60 * 15,
      sendMagicLink: async ({ email, url }) => {
        // The row for this link already exists, so more than the limit means this one is over it.
        if ((await recentLinksFor(email)) > LINKS_PER_EMAIL) {
          throw new APIError("TOO_MANY_REQUESTS", {
            message: "Too many login links were requested for this email. Please wait a few minutes, then try again.",
          })
        }
        await sendEmail({
          to: email,
          subject: "Your BlockBusters login link",
          html: emailLayout(
            "Log in to BlockBusters Trivia",
            "Click the button below to log in. This link expires in 15 minutes and works once.",
            "Log in",
            url,
            { note: "If you didn’t ask for this email, you can safely ignore it. Nobody can log in without this link." }
          ),
        })
      },
    }),
    // Bot check on the login form (Cloudflare Turnstile). Off until TURNSTILE_SECRET_KEY is set.
    // Without it, bots used the form to email login links to strangers' addresses.
    ...(process.env.TURNSTILE_SECRET_KEY
      ? [
          captcha({
            provider: "cloudflare-turnstile",
            secretKey: process.env.TURNSTILE_SECRET_KEY,
            endpoints: ["/sign-in/magic-link"],
            // Reject tokens minted for another action or on another site using the same widget.
            expectedAction: "login",
            allowedHostnames: [new URL(siteUrl).hostname],
          }),
        ]
      : []),
    nextCookies(),
  ],
})
