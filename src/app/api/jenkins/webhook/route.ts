import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Project } from "@/models/Project";
import { ApprovalRequest } from "@/models/ApprovalRequest";

const WEBHOOK_SECRET = process.env.JENKINS_WEBHOOK_SECRET!;

export async function POST(req: Request) {
  const secret = req.headers.get("x-webhook-secret");
  if (secret !== WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const {
    jenkinsJobName,
    jenkinsBuildNumber,
    jenkinsInputId,
    jenkinsFullJobName,
    stage,          // "FEATURE_TO_DEV" | "DEV_TO_PREPROD" | "PREPROD_TO_UAT" | "UAT_TO_PROD"
    sourceBranch,
    targetBranch,
    commits,        // [{ commitId, message, author }]
    chainId,
  } = body;

  if (!jenkinsJobName || !stage || !jenkinsInputId) {
    return NextResponse.json(
      { error: "jenkinsJobName, stage, jenkinsInputId are required" },
      { status: 400 }
    );
  }

  await connectDB();

  const project = await Project.findOne({ jenkinsJobName });
  if (!project) {
    return NextResponse.json(
      { error: `No project linked to Jenkins job "${jenkinsJobName}"` },
      { status: 404 }
    );
  }

  const roleForStage: Record<string, string> = {
    FEATURE_TO_DEV: "TEAM_LEAD",
    DEV_TO_PREPROD: "MANAGER",
    PREPROD_TO_UAT: "RELEASE_MANAGER",
    UAT_TO_PROD: "DEPLOYMENT_MANAGER",
  };

  const approvalRequest = await ApprovalRequest.create({
    projectId: project._id,
    chainId: chainId || `${jenkinsJobName}-${jenkinsBuildNumber}`,
    sourceBranch,
    targetBranch,
    stage,
    requiredRole: roleForStage[stage],
    commits: commits || [],
    jenkinsJobName,
    jenkinsBuildNumber,
    jenkinsInputId,
    jenkinsFullJobName,
    status: "PENDING",
  });

  return NextResponse.json(approvalRequest, { status: 201 });
}