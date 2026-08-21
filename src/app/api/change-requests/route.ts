import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import { ApprovalRequest } from "@/models/ApprovalRequest";
import { Project } from "@/models/Project";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectDB();

  const memberProjects = await Project.find({ "team.userEmail": session.user.email });
  const memberProjectIds = memberProjects.map((project) => project._id);
  const ownRequests = await ApprovalRequest.find({ createdBy: session.user.email }).select("projectId chainId");
  const projectIds = [...new Set([
    ...memberProjectIds.map((id) => id.toString()),
    ...ownRequests.map((request) => request.projectId.toString()),
  ])];
  const projects = projectIds.length
    ? await Project.find({ _id: { $in: projectIds } }).select("name")
    : [];
  const projectNames = new Map(projects.map((project) => [project._id.toString(), project.name]));

  const activeRequests = await ApprovalRequest.find({
    projectId: { $in: projectIds },
    status: { $in: ["DRAFT", "QUEUED", "PENDING"] },
  }).sort({ createdAt: -1 });

  const ownChainIds = [...new Set(ownRequests.map((request) => request.chainId))];
  const historyRequests = ownChainIds.length
    ? await ApprovalRequest.find({
        chainId: { $in: ownChainIds },
        status: { $nin: ["DRAFT", "QUEUED", "PENDING"] },
      }).sort({ createdAt: -1 }).limit(50)
    : [];

  const formatRequest = (request: typeof activeRequests[number]) => ({
    ...request.toObject(),
    projectName: projectNames.get(request.projectId.toString()) || "Unknown project",
  });

  return NextResponse.json(
    {
      active: activeRequests.map(formatRequest),
      history: historyRequests.map(formatRequest),
    }
  );
}