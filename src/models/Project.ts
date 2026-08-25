import mongoose, { Schema } from "mongoose";

const ProjectSchema = new Schema({
  name: { type: String, required: true },          // e.g. "payment-service"
  repositoryUrl: { type: String, required: true },  // git remote
  jenkinsJobName: { type: String, required: true },  // matches Jenkins job/folder name

  branchMap: {
    feature: { type: String, default: "feature/*" },
    dev: { type: String, default: "develop" },
    preprod: { type: String, default: "preprod" },
    uat: { type: String, default: "uat" },
    prod: { type: String, default: "main" },
  },

  // Per-project role assignment — this answers your earlier question:
  // someone can be Lead on Project A and Manager on Project B.
  team: [
    {
      userEmail: String,
      role: {
        type: String,
        enum: ["TEAM_LEAD", "MANAGER", "RELEASE_MANAGER", "DEPLOYMENT_MANAGER"],
      },
    },
  ],

  functionalApprovers: [
    {
      userEmail: { type: String, required: true },
      order: { type: Number, required: true },
    },
  ],

  createdBy: String,
  createdAt: { type: Date, default: Date.now },
});

export const Project =
  mongoose.models.Project || mongoose.model("Project", ProjectSchema);