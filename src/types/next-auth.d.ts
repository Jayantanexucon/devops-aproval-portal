import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id?: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
      isAdmin?: boolean;
      canCreateProject?: boolean;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    userId?: string;
    isAdmin?: boolean;
    canCreateProject?: boolean;
    githubAccessToken?: string;
    githubRefreshToken?: string;
    githubTokenExpiresAt?: number;
    githubUsername?: string;
  }
}
