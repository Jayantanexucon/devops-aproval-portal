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

  const projects = await Project.find({ "team.userEmail": session.user.email });

  const results = [];
  for (const project of projects) {
    const myRoles = project.team
      .filter((m: any) => m.userEmail === session.user!.email)
      .map((m: any) => m.role);

    const pending = await ApprovalRequest.find({
      projectId: project._id,
      status: "PENDING",
      requiredRole: { $in: myRoles },
    });

    results.push(...pending.map((r) => ({ ...r.toObject(), projectName: project.name })));
  }

  return NextResponse.json(results);
}