import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import { ApprovalRequest } from "@/models/ApprovalRequest";
import { ApprovalHistory } from "@/models/ApprovalHistory";
import { Project } from "@/models/Project";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectDB();

  // Everything this user has personally acted on
  const historyEntries = await ApprovalHistory.find({
    actedBy: session.user.email,
  }).sort({ actedAt: -1 }).limit(20);

  const results = [];
  for (const entry of historyEntries) {
    const request = await ApprovalRequest.findById(entry.approvalRequestId);
    if (!request) continue;

    const project = await Project.findById(request.projectId);

    results.push({
      _id: entry._id,
      projectName: project?.name || "Unknown project",
      stage: entry.stage,
      action: entry.action,
      actedAt: entry.actedAt,
      comments: entry.comments,
      sourceBranch: request.sourceBranch,
      targetBranch: request.targetBranch,
      jenkinsBuildNumber: request.jenkinsBuildNumber,
    });
  }

  return NextResponse.json(results);
}