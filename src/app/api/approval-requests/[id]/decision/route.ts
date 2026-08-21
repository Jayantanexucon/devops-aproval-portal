import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import { ApprovalRequest } from "@/models/ApprovalRequest";
import { Project } from "@/models/Project";
import { ApprovalHistory } from "@/models/ApprovalHistory";
import { proceedApproval, abortApproval, getPendingInput } from "@/lib/jenkins";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const body = await req.json();
  const { action, comments } = body;

  if (!["APPROVE", "REJECT"].includes(action)) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  await connectDB();

  const approvalRequest = await ApprovalRequest.findById(id);
  if (!approvalRequest) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (approvalRequest.status !== "PENDING") {
    return NextResponse.json(
      { error: `Already resolved: ${approvalRequest.status}` },
      { status: 409 }
    );
  }

  const project = await Project.findById(approvalRequest.projectId);
  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const isAuthorized = project.team.some(
    (member: any) =>
      member.userEmail === session.user!.email &&
      member.role === approvalRequest.requiredRole
  );

  if (!isAuthorized) {
    return NextResponse.json(
      { error: `You are not the ${approvalRequest.requiredRole} for this project` },
      { status: 403 }
    );
  }

  // CHANGED: use jenkinsFullJobName (the real multibranch path), not jenkinsJobName
  const liveInput = await getPendingInput(
    approvalRequest.jenkinsFullJobName,
    approvalRequest.jenkinsBuildNumber
  );

  if (!liveInput.waiting || !liveInput.inputId) {
    return NextResponse.json(
      { error: "This build is no longer waiting for approval in Jenkins (may have already been resolved)" },
      { status: 409 }
    );
  }

  const jenkinsResult =
    action === "APPROVE"
      ? await proceedApproval(
          approvalRequest.jenkinsFullJobName,   // CHANGED
          approvalRequest.jenkinsBuildNumber,
          liveInput.inputId
        )
      : await abortApproval(
          approvalRequest.jenkinsFullJobName,   // CHANGED
          approvalRequest.jenkinsBuildNumber,
          liveInput.inputId
        );

  if (!jenkinsResult.success) {
    return NextResponse.json(
      { error: "Jenkins call failed", status: jenkinsResult.status },
      { status: 502 }
    );
  }

  approvalRequest.status = action === "APPROVE" ? "APPROVED" : "REJECTED";
  await approvalRequest.save();

  await ApprovalHistory.create({
    approvalRequestId: approvalRequest._id.toString(),
    stage: approvalRequest.stage,
    action: action === "APPROVE" ? "APPROVED" : "REJECTED",
    actedBy: session.user.email,
    comments: comments || "",
  });

  return NextResponse.json({ success: true, approvalRequest });
}