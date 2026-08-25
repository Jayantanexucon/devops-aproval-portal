import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import { ApprovalRequest } from "@/models/ApprovalRequest";
import { ApprovalHistory } from "@/models/ApprovalHistory";
import { Project } from "@/models/Project";

type ProjectTeamMember = { userEmail?: string; role?: string };

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectDB();

  const projects = await Project.find({
    $or: [
      { "team.userEmail": session.user.email },
      { "functionalApprovers.userEmail": session.user.email },
    ],
  });

  const results = [];
  for (const project of projects) {
    const myRoles = project.team
      .filter((m: ProjectTeamMember) => m.userEmail === session.user!.email)
      .map((m: ProjectTeamMember) => m.role);

    const pending = await ApprovalRequest.find({
      projectId: project._id,
      status: "PENDING",
      $or: [
        { requiredRole: { $in: myRoles } },
        { currentApproverEmail: session.user.email },
      ],
    });

    for (const request of pending) {
      const chainRequests = await ApprovalRequest.find({ chainId: request.chainId }).select("_id");
      const requestIds = chainRequests.map((chainRequest) => chainRequest._id.toString());
      const reviewHistory = await ApprovalHistory.find({
        approvalRequestId: { $in: requestIds },
      }).sort({ actedAt: 1 });

      results.push({
        ...request.toObject(),
        projectName: project.name,
        reviewHistory: reviewHistory.map((entry) => ({
          _id: entry._id.toString(),
          stage: entry.stage,
          action: entry.action,
          actedBy: entry.actedBy,
          comments: entry.comments || "",
          actedAt: entry.actedAt,
        })),
      });
    }
  }

  return NextResponse.json(results);
}