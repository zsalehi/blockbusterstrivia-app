import { isJobRequest } from "@/lib/job-token"
import { runUnpaidTeamJob } from "@/lib/unpaid-teams"

export const dynamic = "force-dynamic"

// Reminds, then archives, unpaid teams (src/lib/unpaid-teams.ts). Called hourly by the app itself;
// anyone without the job token gets a 404.
export async function POST(req: Request) {
  if (!isJobRequest(req.headers.get("authorization"))) return new Response("Not found", { status: 404 })
  const result = await runUnpaidTeamJob()
  return Response.json(result)
}
