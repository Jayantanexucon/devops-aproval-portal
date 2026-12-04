import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import { Project } from "@/models/Project";
import { ApprovalRequest } from "@/models/ApprovalRequest";
import { ApprovalHistory } from "@/models/ApprovalHistory";

type ProjectTeamMember = { userEmail?: string; role?: string };

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectDB();

  const email = session.user.email.trim().toLowerCase();
  const emailRegex = new RegExp(
    `^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
    "i"
  );

  const [totalProjects, userProjects, ownRequests, resolvedByUser] =
    await Promise.all([
      Project.countDocuments(),
      Project.find({
        $or: [
          { "team.userEmail": emailRegex },
          { "functionalApprovers.userEmail": emailRegex },
        ],
      }),
      ApprovalRequest.find({
        $or: [{ createdBy: emailRegex }, { submittedBy: emailRegex }],
        status: { $in: ["DRAFT", "QUEUED", "PENDING"] },
        $nor: [{ status: "DRAFT", stage: { $ne: "FEATURE_TO_DEV" } }],
      }).countDocuments(),
      ApprovalHistory.countDocuments({ actedBy: emailRegex }),
    ]);

  let pendingApprovals = 0;
  for (const project of userProjects) {
    const myRoles = project.team
      .filter((member: ProjectTeamMember) => member.userEmail === email)
      .map((member: ProjectTeamMember) => member.role);

    const count = await ApprovalRequest.countDocuments({
      projectId: project._id,
      status: "PENDING",
      $or: [
        { requiredRole: { $in: myRoles } },
        { currentApproverEmail: email },
      ],
    });
    pendingApprovals += count;
  }

  return NextResponse.json({
    totalProjects,
    pendingApprovals,
    activeChangeRequests: ownRequests,
    resolvedByUser,
  });
}
