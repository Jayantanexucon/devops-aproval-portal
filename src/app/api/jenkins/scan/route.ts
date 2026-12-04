import { NextResponse } from "next/server";
import { requireProjectCreator } from "@/lib/requireAdmin";
import { checkJenkinsJob, scanMultibranchJob } from "@/lib/jenkins";

export async function POST(req: Request) {
  const session = await requireProjectCreator();
  if (!session) {
    return NextResponse.json(
      { error: "Pipeline creation permission required" },
      { status: 403 }
    );
  }

  const body = await req.json();
  const jenkinsJobName =
    typeof body.jenkinsJobName === "string" ? body.jenkinsJobName.trim() : "";

  if (!jenkinsJobName) {
    return NextResponse.json(
      { error: "jenkinsJobName is required" },
      { status: 400 }
    );
  }

  const status = await checkJenkinsJob(jenkinsJobName);
  if (!status.reachable) {
    return NextResponse.json(
      { error: "Unable to reach Jenkins server" },
      { status: 502 }
    );
  }
  if (!status.exists) {
    return NextResponse.json(
      { error: `Jenkins job "${jenkinsJobName}" does not exist` },
      { status: 404 }
    );
  }

  const result = await scanMultibranchJob(jenkinsJobName);
  if (!result.success) {
    return NextResponse.json(
      { error: `Jenkins scan failed (HTTP ${result.status})` },
      { status: 502 }
    );
  }

  return NextResponse.json({
    success: true,
    jenkinsJobName,
    message: `Triggered branch scan for "${jenkinsJobName}".`,
  });
}
