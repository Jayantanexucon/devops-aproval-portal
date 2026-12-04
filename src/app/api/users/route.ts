import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { User } from "@/models/User";
import { requireAdmin } from "@/lib/requireAdmin";

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET() {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const users = await User.find()
    .select("name email isAdmin canCreateProject")
    .sort({ email: 1 })
    .lean();
  return NextResponse.json(
    users.map((user) => ({
      _id: user._id.toString(),
      name: user.name || user.email,
      email: user.email,
      isAdmin: Boolean(user.isAdmin),
      canCreateProject: Boolean(user.canCreateProject),
    }))
  );
}

export async function POST(req: Request) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const normalizedEmail =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const canCreateProject = Boolean(body.canCreateProject);

  if (!normalizedEmail) {
    return NextResponse.json({ error: "email required" }, { status: 400 });
  }

  await connectDB();

  const existing = await User.findOne({
    email: new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i"),
  }).select("name email isAdmin canCreateProject");
  if (existing) {
    return NextResponse.json(
      { error: "A user with this email already exists", user: existing },
      { status: 409 }
    );
  }

  const created = await User.create({
    email: normalizedEmail,
    name: name || normalizedEmail,
    isAdmin: false,
    canCreateProject,
  });

  return NextResponse.json(
    {
      _id: created._id,
      name: created.name,
      email: created.email,
      isAdmin: Boolean(created.isAdmin),
      canCreateProject: Boolean(created.canCreateProject),
    },
    { status: 201 }
  );
}
