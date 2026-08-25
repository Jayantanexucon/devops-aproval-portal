import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { Project } from "@/models/Project";
import { requireAdmin } from "@/lib/requireAdmin";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const body = await req.json();

  if (body.functionalApprovers !== undefined) {
    if (!Array.isArray(body.functionalApprovers)) {
      return NextResponse.json({ error: "functionalApprovers must be an array" }, { status: 400 });
    }

    const functionalApprovers = body.functionalApprovers.map(
      (approver: { userEmail?: string; order?: number }, index: number) => ({
        userEmail: approver.userEmail?.trim().toLowerCase(),
        order: index + 1,
      })
    );

    if (functionalApprovers.some((approver: { userEmail?: string }) => !approver.userEmail)) {
      return NextResponse.json({ error: "Each functional approver needs an email" }, { status: 400 });
    }

    body.functionalApprovers = functionalApprovers;
  }

  await connectDB();

  if (body.functionalApprovers !== undefined) {
    const result = await Project.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(id) },
      { $set: { functionalApprovers: body.functionalApprovers } }
    );
    if (!result.matchedCount) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(await Project.findById(id));
  }

  const project = await Project.findByIdAndUpdate(
    id,
    { $set: body }, // e.g. { team: [...] or branchMap: {...} }
    { new: true }
  );
  if (!project) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(project);
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  await connectDB();
  const project = await Project.findById(id);
  if (!project) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(project);
}