import mongoose, { Schema } from "mongoose";

const ApprovalHistorySchema = new Schema({
  approvalRequestId: String,
  stage: String,
  action: String,       // APPROVED | REJECTED
  actedBy: String,
  comments: String,
  actedAt: { type: Date, default: Date.now },
});

export const ApprovalHistory =
  mongoose.models.ApprovalHistory ||
  mongoose.model("ApprovalHistory", ApprovalHistorySchema);