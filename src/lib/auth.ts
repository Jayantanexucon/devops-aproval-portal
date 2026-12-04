import type { NextAuthOptions } from "next-auth";
import AzureADProvider from "next-auth/providers/azure-ad";
import GitHubProvider from "next-auth/providers/github";
import { connectDB } from "@/lib/mongodb";
import { User } from "@/models/User";
import {
  getGitHubVerifiedEmails,
  refreshGitHubAccessToken,
} from "@/lib/github";

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function findInvitedUser(emails: string[]) {
  const normalized = [...new Set(
    emails
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  )];
  if (normalized.length === 0) return null;

  return User.findOne({
    $or: normalized.map((email) => ({
      email: new RegExp(`^${escapeRegex(email)}$`, "i"),
    })),
  });
}

export const authOptions: NextAuthOptions = {
  providers: [
    AzureADProvider({
      clientId: process.env.AZURE_AD_CLIENT_ID!,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
      tenantId: process.env.AZURE_AD_TENANT_ID!,
      allowDangerousEmailAccountLinking: true,
      checks: ["pkce", "state"],
    }),
    GitHubProvider({
      clientId: process.env.GITHUB_CLIENT_ID ?? "",
      clientSecret: process.env.GITHUB_CLIENT_SECRET ?? "",
      authorization: {
        params: {
          scope: "read:user user:email repo admin:repo_hook",
        },
      },
    }),
  ],

  secret: process.env.NEXTAUTH_SECRET,

  pages: {
    signIn: "/",
    error: "/",
  },

  callbacks: {
    async signIn({ user, account }) {
      await connectDB();

      if (account?.provider === "github") {
        if (!account.access_token) return false;

        const verifiedEmails = await getGitHubVerifiedEmails(account.access_token);
        const invitedUser = await findInvitedUser(verifiedEmails);
        if (!invitedUser) {
          return false;
        }

        const canonicalEmail = invitedUser.email.trim().toLowerCase();
        if (user.name && invitedUser.name !== user.name) {
          invitedUser.name = user.name;
          await invitedUser.save();
        }

        // Bind session email to the invited portal record so team roles match consistently
        user.email = canonicalEmail;
        return true;
      }

      if (!user.email) return false;

      const invitedUser = await findInvitedUser([user.email]);
      if (!invitedUser) {
        return false;
      }

      const canonicalEmail = invitedUser.email.trim().toLowerCase();
      if (user.name && invitedUser.name !== user.name) {
        invitedUser.name = user.name;
        await invitedUser.save();
      }

      user.email = canonicalEmail;
      return true;
    },

    async jwt({ token, user, account, profile }) {
      if (user?.email) {
        token.email = user.email.trim().toLowerCase();
      }

      if (account?.provider === "github") {
        token.githubAccessToken = account.access_token;
        token.githubRefreshToken = account.refresh_token;
        token.githubTokenExpiresAt = account.expires_at
          ? account.expires_at * 1000
          : undefined;
        const githubProfile = profile as { login?: string } | undefined;
        if (githubProfile?.login) {
          token.githubUsername = githubProfile.login;
        }
      } else if (
        token.githubAccessToken &&
        token.githubRefreshToken &&
        token.githubTokenExpiresAt &&
        Date.now() >= token.githubTokenExpiresAt - 60_000
      ) {
        const refreshed = await refreshGitHubAccessToken(token.githubRefreshToken);
        if (refreshed) {
          token.githubAccessToken = refreshed.accessToken;
          token.githubRefreshToken = refreshed.refreshToken;
          token.githubTokenExpiresAt = refreshed.expiresAt;
        } else {
          token.githubAccessToken = undefined;
          token.githubRefreshToken = undefined;
          token.githubTokenExpiresAt = undefined;
        }
      }

      return token;
    },

    async session({ session, token }) {
      const email = (token.email || session.user?.email)?.trim().toLowerCase();
      if (email && session.user) {
        await connectDB();
        const dbUser = await User.collection.findOne<{
          _id: { toString(): string };
          email: string;
          isAdmin?: boolean;
          canCreateProject?: boolean;
        }>({
          email: new RegExp(`^${escapeRegex(email)}$`, "i"),
        });
        if (dbUser) {
          session.user.email = dbUser.email;
          session.user.id = dbUser._id.toString();
          session.user.isAdmin = Boolean(dbUser.isAdmin);
          session.user.canCreateProject = Boolean(dbUser.canCreateProject);
        } else {
          session.user.isAdmin = false;
          session.user.canCreateProject = false;
        }
      }
      return session;
    },
  },
};
