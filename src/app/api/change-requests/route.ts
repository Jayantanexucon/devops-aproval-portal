import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import { ApprovalRequest } from "@/models/ApprovalRequest";
import { Project } from "@/models/Project";

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectDB();

  const emailRegex = new RegExp(`^${escapeRegex(session.user.email.trim())}$`, "i");

  const ownRequests = await ApprovalRequest.find({
    $or: [{ createdBy: emailRegex }, { submittedBy: emailRegex }],
  })
    .select("projectId chainId")
    .lean();

  const activeRequests = await ApprovalRequest.find({
    $or: [{ createdBy: emailRegex }, { submittedBy: emailRegex }],
    status: { $in: ["DRAFT", "QUEUED", "PENDING"] },
    $nor: [{ status: "DRAFT", stage: { $ne: "FEATURE_TO_DEV" } }],
  }).sort({ createdAt: -1 });

  const ownChainIds = [...new Set(ownRequests.map((request) => request.chainId))];
  const historyRequests = ownChainIds.length
    ? await ApprovalRequest.find({
        chainId: { $in: ownChainIds },
        status: { $nin: ["DRAFT", "QUEUED", "PENDING"] },
      })
        .sort({ createdAt: -1 })
        .limit(50)
    : [];

  const projectIds = [
    ...new Set([
      ...activeRequests.map((request) => request.projectId.toString()),
      ...historyRequests.map((request) => request.projectId.toString()),
    ]),
  ];

  const projects = projectIds.length
    ? await Project.find({ _id: { $in: projectIds } }).select("name")
    : [];
  const projectNames = new Map(
    projects.map((project) => [project._id.toString(), project.name])
  );

  const formatRequest = (request: typeof activeRequests[number]) => ({
    ...request.toObject(),
    projectName:
      projectNames.get(request.projectId.toString()) || "Unknown project",
  });

  return NextResponse.json({
    active: activeRequests.map(formatRequest),
    history: historyRequests.map(formatRequest),
  });
}
