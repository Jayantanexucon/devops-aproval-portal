import mongoose, { Schema } from "mongoose";

const ApprovalRequestSchema = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
  chainId: { type: String, required: true }, // groups all gates of one release together

  sourceBranch: String,
  targetBranch: String,
  description: { type: String, default: "" },
  createdBy: String,
  submittedBy: String,
  submittedAt: Date,
  approvedByEmail: String,
  approvedByName: String,
  parentRequestId: String,
  functionalStep: Number,
  functionalTotal: Number,
  currentApproverEmail: String,
  portalOnly: { type: Boolean, default: false },

  stage: {
    type: String,
    enum: ["FEATURE_TO_DEV", "DEV_TO_PREPROD", "PREPROD_TO_UAT", "FUNCTIONAL_APPROVAL", "UAT_TO_PROD"],
    required: true,
  },
  jenkinsFullJobName: String,

  requiredRole: {
    type: String,
    enum: ["TEAM_LEAD", "MANAGER", "RELEASE_MANAGER", "FUNCTIONAL_APPROVER", "DEPLOYMENT_MANAGER"],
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

if (process.env.NODE_ENV !== "production" && mongoose.models.ApprovalRequest) {
  mongoose.deleteModel("ApprovalRequest");
}

export const ApprovalRequest =
  mongoose.models.ApprovalRequest ||
  mongoose.model("ApprovalRequest", ApprovalRequestSchema);