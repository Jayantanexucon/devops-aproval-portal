import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import { ApprovalRequest } from "@/models/ApprovalRequest";
import { Project } from "@/models/Project";
import { ApprovalHistory } from "@/models/ApprovalHistory";
import { proceedApproval, abortApproval, getPendingInput, triggerBuild } from "@/lib/jenkins";

type ProjectTeamMember = { userEmail?: string; role?: string };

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
    (member: ProjectTeamMember) =>
      member.userEmail === session.user!.email &&
      member.role === approvalRequest.requiredRole
  );
  const isFunctionalAuthorized =
    approvalRequest.stage === "FUNCTIONAL_APPROVAL" &&
    approvalRequest.currentApproverEmail === session.user.email &&
    project.functionalApprovers?.some(
      (member: { userEmail?: string }) => member.userEmail === session.user!.email
    );

  if (!isAuthorized && !isFunctionalAuthorized) {
    return NextResponse.json(
      { error: `You are not authorized for this approval` },
      { status: 403 }
    );
  }

  if (approvalRequest.portalOnly) {
    if (action === "APPROVE") {
      const functionalApprovers = [...(project.functionalApprovers || [])].sort(
        (first, second) => first.order - second.order
      );
      const currentStep = approvalRequest.functionalStep || 1;
      const nextApprover = functionalApprovers[currentStep];

      if (nextApprover) {
        await ApprovalRequest.create({
          projectId: approvalRequest.projectId,
          chainId: approvalRequest.chainId,
          sourceBranch: approvalRequest.sourceBranch,
          targetBranch: approvalRequest.targetBranch,
          stage: "FUNCTIONAL_APPROVAL",
          requiredRole: "FUNCTIONAL_APPROVER",
          description: approvalRequest.description || "",
          commits: approvalRequest.commits || [],
          jenkinsJobName: approvalRequest.jenkinsJobName,
          jenkinsFullJobName: approvalRequest.jenkinsFullJobName,
          parentRequestId: approvalRequest._id.toString(),
          functionalStep: currentStep + 1,
          functionalTotal: functionalApprovers.length,
          currentApproverEmail: nextApprover.userEmail,
          portalOnly: true,
          status: "PENDING",
        });
      } else {
        const technicalRequest = await ApprovalRequest.create({
          projectId: approvalRequest.projectId,
          chainId: approvalRequest.chainId,
          sourceBranch: "uat",
          targetBranch: "main",
          stage: "UAT_TO_PROD",
          requiredRole: "DEPLOYMENT_MANAGER",
          description: approvalRequest.description || "",
          createdBy: approvalRequest.createdBy,
          commits: approvalRequest.commits || [],
          jenkinsJobName: approvalRequest.jenkinsJobName,
          jenkinsFullJobName: approvalRequest.jenkinsFullJobName,
          parentRequestId: approvalRequest._id.toString(),
          status: "QUEUED",
        });

        const jenkinsResult = await triggerBuild(
          approvalRequest.jenkinsFullJobName,
          { APPROVAL_REQUEST_ID: technicalRequest._id.toString() }
        );
        if (!jenkinsResult.success) {
          await ApprovalRequest.findByIdAndDelete(technicalRequest._id);
          return NextResponse.json(
            { error: "Unable to start the deployment approval build", status: jenkinsResult.status },
            { status: 502 }
          );
        }
      }
    }

    approvalRequest.status = action === "APPROVE" ? "APPROVED" : "REJECTED";
    await approvalRequest.save();

    await ApprovalHistory.create({
      approvalRequestId: approvalRequest._id.toString(),
      stage: approvalRequest.stage,
      action: approvalRequest.status,
      actedBy: session.user.email,
      comments: comments || "",
    });

    return NextResponse.json({ success: true, approvalRequest });
  }

  if (action === "APPROVE") {
    // Persist approver identity before resuming Jenkins so Merge stage sees it immediately
    approvalRequest.approvedByEmail = session.user.email;
    approvalRequest.approvedByName = session.user.name || session.user.email;
    await approvalRequest.save();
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
    if (action === "APPROVE") {
      approvalRequest.approvedByEmail = undefined;
      approvalRequest.approvedByName = undefined;
      await approvalRequest.save();
    }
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