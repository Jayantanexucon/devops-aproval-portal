import mongoose, { Schema } from "mongoose";

const UserSchema = new Schema({
  name: String,
  email: { type: String, unique: true },
  // Global roles (e.g. ADMIN) live here; per-project roles live in Project.team
  isAdmin: { type: Boolean, default: false },
});

export const User = mongoose.models.User || mongoose.model("User", UserSchema);