// Runs once when the server starts. Scheduled jobs live in instrumentation-node.ts (Node only).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.JOBS_ENABLED === "true") {
    const { startScheduledJobs } = await import("./instrumentation-node")
    startScheduledJobs()
  }
}
