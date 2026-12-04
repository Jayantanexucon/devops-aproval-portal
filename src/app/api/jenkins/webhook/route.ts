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
    eventType: rawEventType,
    jenkinsJobName,
    jenkinsBuildNumber,
    jenkinsInputId,
    jenkinsFullJobName,
    approvalRequestId,
    parentRequestId,
    stage,          // "FEATURE_TO_DEV" | "DEV_TO_PREPROD" | "PREPROD_TO_UAT" | "UAT_TO_PROD"
    sourceBranch,
    targetBranch,
    commits,        // [{ commitId, message, author }]
    description,
    authorEmail,
  } = body;
  const eventType = rawEventType || "CHANGE_AVAILABLE";

  if (!jenkinsJobName || !sourceBranch) {
    return NextResponse.json(
      { error: "jenkinsJobName and sourceBranch are required" },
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

  if (eventType === "FUNCTIONAL_APPROVALS_STARTED") {
    const functionalApprovers = [...(project.functionalApprovers || [])].sort(
      (first, second) => first.order - second.order
    );
    if (!parentRequestId || !targetBranch || functionalApprovers.length === 0) {
      return NextResponse.json(
        { error: "Functional approvers must be configured before UAT promotion" },
        { status: 400 }
      );
    }

    const parent = await ApprovalRequest.findById(parentRequestId);
    if (!parent) {
      return NextResponse.json({ error: "Parent approval request not found" }, { status: 404 });
    }

    const existing = await ApprovalRequest.findOne({
      parentRequestId,
      stage: "FUNCTIONAL_APPROVAL",
      functionalStep: 1,
    });
    if (existing) return NextResponse.json(existing);

    const approvalRequest = await ApprovalRequest.create({
      projectId: project._id,
      chainId: parent.chainId,
      sourceBranch,
      targetBranch,
      stage: "FUNCTIONAL_APPROVAL",
      requiredRole: "FUNCTIONAL_APPROVER",
      description: parent.description || "",
      commits: commits || [],
      jenkinsJobName,
      jenkinsBuildNumber,
      jenkinsFullJobName,
      parentRequestId,
      functionalStep: 1,
      functionalTotal: functionalApprovers.length,
      currentApproverEmail: functionalApprovers[0].userEmail,
      portalOnly: true,
      status: "PENDING",
    });

    return NextResponse.json(approvalRequest, { status: 201 });
  }

  if (eventType === "APPROVAL_STARTED") {
    if (!approvalRequestId || !stage || !jenkinsInputId) {
      return NextResponse.json(
        { error: "approvalRequestId, stage, and jenkinsInputId are required" },
        { status: 400 }
      );
    }

    const approvalRequest = await ApprovalRequest.findOneAndUpdate(
      {
        _id: approvalRequestId,
        status: "QUEUED",
        $or: [
          {
            submittedBy: { $exists: true, $ne: "" },
            submittedAt: { $exists: true },
          },
          {
            stage: "UAT_TO_PROD",
            parentRequestId: { $exists: true, $ne: "" },
          },
        ],
      },
      {
        $set: {
          stage,
          targetBranch,
          jenkinsBuildNumber,
          jenkinsInputId,
          jenkinsFullJobName,
          status: "PENDING",
        },
      },
      { new: true }
    );

    if (!approvalRequest) {
      return NextResponse.json({ error: "Approval request not found" }, { status: 404 });
    }

    return NextResponse.json(approvalRequest);
  }

  if (eventType === "CHAIN_CONTINUATION") {
    if (!parentRequestId || !stage || !targetBranch || !jenkinsInputId || !roleForStage[stage]) {
      return NextResponse.json(
        { error: "parentRequestId, stage, targetBranch, jenkinsInputId, and a valid stage are required" },
        { status: 400 }
      );
    }

    const parent = await ApprovalRequest.findById(parentRequestId);
    if (!parent) {
      return NextResponse.json({ error: "Parent approval request not found" }, { status: 404 });
    }

    const existing = await ApprovalRequest.findOne({
      jenkinsFullJobName,
      jenkinsBuildNumber,
    });
    if (existing) return NextResponse.json(existing);

    const approvalRequest = await ApprovalRequest.create({
      projectId: project._id,
      chainId: parent.chainId,
      sourceBranch,
      targetBranch,
      stage,
      requiredRole: roleForStage[stage],
      description: parent.description || "",
      commits: commits || [],
      jenkinsJobName,
      jenkinsBuildNumber,
      jenkinsInputId,
      jenkinsFullJobName,
      parentRequestId,
      status: "PENDING",
    });

    return NextResponse.json(approvalRequest, { status: 201 });
  }

  if (eventType === "CHANGE_AVAILABLE") {
    if (!stage || !roleForStage[stage]) {
      return NextResponse.json({ error: "A valid approval stage is required" }, { status: 400 });
    }

    // Only feature/* pushes should create new change-request drafts;
    // initial scans of develop/preprod/uat must not spawn standalone drafts.
    if (stage !== "FEATURE_TO_DEV") {
      return NextResponse.json({
        skipped: true,
        reason: "Only feature branch pushes initiate new change request drafts",
      });
    }

    const normalizedAuthorEmail =
      typeof authorEmail === "string" ? authorEmail.trim().toLowerCase() : "";

    const existingDraft = await ApprovalRequest.findOne({
      projectId: project._id,
      jenkinsFullJobName,
      sourceBranch,
      jenkinsBuildNumber,
      status: "DRAFT",
    });

    if (existingDraft) {
      existingDraft.jenkinsBuildNumber = jenkinsBuildNumber;
      existingDraft.commits = commits || existingDraft.commits;
      if (normalizedAuthorEmail && !existingDraft.createdBy) {
        existingDraft.createdBy = normalizedAuthorEmail;
      }
      await existingDraft.save();
      return NextResponse.json(existingDraft);
    }

    const approvalRequest = await ApprovalRequest.create({
      projectId: project._id,
      chainId: `${jenkinsJobName}-${sourceBranch}-${jenkinsBuildNumber}`,
      sourceBranch,
      targetBranch,
      stage,
      requiredRole: roleForStage[stage],
      description: description || "",
      createdBy: normalizedAuthorEmail,
      commits: commits || [],
      jenkinsJobName,
      jenkinsBuildNumber,
      jenkinsFullJobName,
      status: "DRAFT",
    });

    return NextResponse.json(approvalRequest, { status: 201 });
  }

  return NextResponse.json({ error: `Unsupported Jenkins event: ${eventType}` }, { status: 400 });
}