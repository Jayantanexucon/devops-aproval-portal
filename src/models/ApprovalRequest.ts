import mongoose, { Schema } from "mongoose";

const ApprovalRequestSchema = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
  chainId: { type: String, required: true }, // groups all 4 gates of one release together

  sourceBranch: String,
  targetBranch: String,
  description: { type: String, default: "" },
  createdBy: String,
  submittedBy: String,
  submittedAt: Date,
  parentRequestId: String,

  stage: {
    type: String,
    enum: ["FEATURE_TO_DEV", "DEV_TO_PREPROD", "PREPROD_TO_UAT", "UAT_TO_PROD"],
    required: true,
  },
  jenkinsFullJobName: String,

  requiredRole: {
    type: String,
    enum: ["TEAM_LEAD", "MANAGER", "RELEASE_MANAGER", "DEPLOYMENT_MANAGER"],
    required: true,
  },

  commits: [
    { commitId: String, message: String, author: String },
  ],

  jenkinsJobName: String,
  jenkinsBuildNumber: Number,
  jenkinsInputId: String,

  status: {
    type: String,
    enum: ["DRAFT", "QUEUED", "PENDING", "APPROVED", "REJECTED", "MERGED", "FAILED"],
    default: "PENDING",
  },

  createdAt: { type: Date, default: Date.now },
});

export const ApprovalRequest =
  mongoose.models.ApprovalRequest ||
  mongoose.model("ApprovalRequest", ApprovalRequestSchema);