import { jobToken } from "./lib/job-token"

const HOUR = 60 * 60 * 1000

// The server calls its own job route on a timer instead of importing the job here, so the job runs
// inside Next's normal request handling (server-only modules, revalidatePath) like any other route.
// Off unless JOBS_ENABLED=true (set in docker-compose.yml), so `next dev` and test servers never run it.
export function startScheduledJobs() {
  const token = jobToken()
  if (!token) {
    console.error("[jobs] BETTER_AUTH_SECRET is not set; scheduled jobs are off")
    return
  }
  const url = `http://127.0.0.1:${process.env.PORT ?? 3000}/api/jobs/unpaid-teams`
  const run = async () => {
    try {
      const res = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}` } })
      const body = await res.text()
      if (!res.ok) console.error(`[jobs] unpaid-teams: HTTP ${res.status} ${body.slice(0, 200)}`)
      else if (!/"reminded":0,"archived":0|"skipped":true/.test(body)) console.log(`[jobs] unpaid-teams: ${body}`)
    } catch (err) {
      console.error("[jobs] unpaid-teams failed", err)
    }
  }
  // First run two minutes after start (the server is listening by then), then hourly.
  setTimeout(() => {
    void run()
    setInterval(() => void run(), HOUR).unref()
  }, 2 * 60 * 1000).unref()
}
