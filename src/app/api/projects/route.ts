import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Project } from "@/models/Project";
import { requireProjectCreator } from "@/lib/requireAdmin";

export async function GET() {
  await connectDB();
  const projects = await Project.find().sort({ createdAt: -1 });
  return NextResponse.json(projects);
}

export async function POST(req: Request) {
  const session = await requireProjectCreator();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const { name, repositoryUrl, jenkinsJobName, branchMap, team } = body;

  if (!name || !repositoryUrl || !jenkinsJobName) {
    return NextResponse.json(
      { error: "name, repositoryUrl, jenkinsJobName are required" },
      { status: 400 }
    );
  }

  await connectDB();

  const project = await Project.create({
    name,
    repositoryUrl,
    jenkinsJobName,
    branchMap: branchMap || undefined, // falls back to schema defaults
    team: team || [],
    createdBy: session.user?.email,
  });

  return NextResponse.json(project, { status: 201 });
}