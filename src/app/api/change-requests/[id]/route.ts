import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongodb";
import { ApprovalRequest } from "@/models/ApprovalRequest";

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Invalid request id" }, { status: 400 });
  }

  await connectDB();

  const request = await ApprovalRequest.findById(id);
  if (!request) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (request.status !== "DRAFT") {
    return NextResponse.json(
      { error: "Only DRAFT requests can be dismissed" },
      { status: 409 }
    );
  }

  const userEmail = session.user.email.trim().toLowerCase();
  const isAuthor = request.createdBy?.trim().toLowerCase() === userEmail;
  if (!isAuthor && !session.user.isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await ApprovalRequest.findByIdAndDelete(id);
  return NextResponse.json({ success: true });
}
