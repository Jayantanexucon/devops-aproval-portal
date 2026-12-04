import mongoose, { Schema } from "mongoose";

const UserSchema = new Schema({
  name: String,
  email: { type: String, unique: true, lowercase: true, trim: true },
  // Global roles (e.g. ADMIN) live here; per-project roles live in Project.team
  isAdmin: { type: Boolean, default: false },
  canCreateProject: { type: Boolean, default: false },
});

if (process.env.NODE_ENV !== "production" && mongoose.models.User) {
  mongoose.deleteModel("User");
}

export const User = mongoose.models.User || mongoose.model("User", UserSchema);
