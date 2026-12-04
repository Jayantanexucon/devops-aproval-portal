import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { ApprovalRequest } from "@/models/ApprovalRequest";
import { ApprovalHistory } from "@/models/ApprovalHistory";
import { User } from "@/models/User";

const WEBHOOK_SECRET = process.env.JENKINS_WEBHOOK_SECRET!;

export async function GET(req: NextRequest) {
  const secret = req.headers.get("x-webhook-secret");
  if (secret !== WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const requestId = req.nextUrl.searchParams.get("requestId")?.trim() || "";
  if (!requestId || !mongoose.Types.ObjectId.isValid(requestId)) {
    return NextResponse.json({ error: "Valid requestId is required" }, { status: 400 });
  }

  await connectDB();

  const approvalRequest = await ApprovalRequest.findById(requestId).select(
    "approvedByEmail approvedByName submittedBy createdBy"
  );
  if (!approvalRequest) {
    return NextResponse.json({ error: "Approval request not found" }, { status: 404 });
  }

  let approvedByEmail: string = approvalRequest.approvedByEmail || "";
  let approvedByName: string = approvalRequest.approvedByName || "";

  if (!approvedByEmail) {
    const latestApproval = await ApprovalHistory.findOne({
      approvalRequestId: requestId,
      action: "APPROVED",
    }).sort({ actedAt: -1 });
    if (latestApproval?.actedBy) {
      approvedByEmail = latestApproval.actedBy;
    }
  }

  if (approvedByEmail && !approvedByName) {
    const userDoc = await User.findOne({ email: approvedByEmail.toLowerCase() }).select("name");
    approvedByName = userDoc?.name || approvedByEmail;
  }

  return NextResponse.json({
    approvedByEmail: approvedByEmail || "jenkins-bot@nexucon.com",
    approvedByName: approvedByName || approvedByEmail || "jenkins-service-account",
    submittedBy: approvalRequest.submittedBy || approvalRequest.createdBy || "",
  });
}
