import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import { ApprovalRequest } from "@/models/ApprovalRequest";
import { Project } from "@/models/Project";
import { triggerBuild } from "@/lib/jenkins";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const sourceBranch = typeof body.sourceBranch === "string" ? body.sourceBranch.trim() : "";
  if (!description || !sourceBranch) {
    return NextResponse.json(
      { error: "A change description and source branch are required" },
      { status: 400 }
    );
  }

  const { id } = await params;
  await connectDB();

  const request = await ApprovalRequest.findById(id);
  if (!request) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!["DRAFT", "QUEUED"].includes(request.status)) {
    return NextResponse.json(
      { error: `This request is already ${request.status}` },
      { status: 409 }
    );
  }

  if (request.stage !== "FEATURE_TO_DEV") {
    return NextResponse.json(
      { error: "Only feature branch drafts can start a new change request" },
      { status: 400 }
    );
  }

  const project = await Project.findById(request.projectId);
  const userEmail = session.user.email.trim().toLowerCase();
  const isProjectMember = project?.team.some(
    (member: { userEmail?: string }) =>
      member.userEmail?.trim().toLowerCase() === userEmail
  );
  const hasAuthor = Boolean(request.createdBy?.trim());
  const isRequestAuthor =
    hasAuthor && request.createdBy.trim().toLowerCase() === userEmail;

  if (!project || (hasAuthor ? !isRequestAuthor : !isProjectMember)) {
    return NextResponse.json(
      {
        error: hasAuthor
          ? `Only the branch author (${request.createdBy}) can submit this change request`
          : "You are not a member of this project",
      },
      { status: 403 }
    );
  }

  request.description = description;
  request.sourceBranch = sourceBranch;
  request.status = "QUEUED";
  request.submittedBy = userEmail;
  request.submittedAt = new Date();
  await request.save();

  try {
    const jobName = request.jenkinsFullJobName || `${request.jenkinsJobName}/${sourceBranch}`;
    const result = await triggerBuild(jobName, { APPROVAL_REQUEST_ID: request._id.toString() });
    if (!result.success) throw new Error(`Jenkins returned ${result.status}`);
  } catch (error) {
    request.status = "DRAFT";
    await request.save();
    console.error("Unable to start Jenkins approval build:", error);
    return NextResponse.json(
      { error: "Unable to start the Jenkins approval build" },
      { status: 502 }
    );
  }

  return NextResponse.json({ success: true, request });
}
