import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { User } from "@/models/User";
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
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Invalid user id" }, { status: 400 });
  }

  const body = await req.json();
  const updates: { canCreateProject?: boolean; isAdmin?: boolean } = {};

  if (typeof body.canCreateProject === "boolean") {
    updates.canCreateProject = body.canCreateProject;
  }

  if (typeof body.isAdmin === "boolean") {
    if (session.user.id === id && body.isAdmin === false) {
      return NextResponse.json(
        { error: "You cannot remove your own admin role" },
        { status: 400 }
      );
    }
    updates.isAdmin = body.isAdmin;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: "No valid permission updates provided" },
      { status: 400 }
    );
  }

  await connectDB();

  const objectId = new mongoose.Types.ObjectId(id);
  const result = await User.collection.updateOne(
    { _id: objectId },
    { $set: updates }
  );

  if (!result.matchedCount) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const doc = await User.collection.findOne({ _id: objectId });
  if (!doc) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json({
    _id: doc._id.toString(),
    name: doc.name || doc.email,
    email: doc.email,
    isAdmin: Boolean(doc.isAdmin),
    canCreateProject: Boolean(doc.canCreateProject),
  });
}
