import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function requireAdmin() {
  const session = await getServerSession(authOptions);

  if (!session?.user || !session.user.isAdmin) {
    return null;
  }

  return session;
}

export async function requireProjectCreator() {
  const session = await getServerSession(authOptions);

  if (!session?.user || (!session.user.isAdmin && !session.user.canCreateProject)) {
    return null;
  }

  return session;
}
