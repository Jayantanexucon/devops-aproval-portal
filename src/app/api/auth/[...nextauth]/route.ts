import NextAuth from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";

const handler = NextAuth(authOptions);

type NextAuthContext = {
  params: Promise<{ nextauth: string[] }>;
};

export async function GET(req: NextRequest, context: NextAuthContext) {
  const hasAppInstallParams =
    req.nextUrl.searchParams.has("installation_id") ||
    req.nextUrl.searchParams.has("setup_action");
  const hasOAuthStateCookie = Boolean(
    req.cookies.get("next-auth.state")?.value ||
      req.cookies.get("__Secure-next-auth.state")?.value
  );

  // GitHub redirects here after App installation when "Request OAuth during installation" is enabled,
  // without a NextAuth OAuth state cookie. Route back to /pipelines instead of failing with OAuthCallback.
  if (
    req.nextUrl.pathname.endsWith("/callback/github") &&
    hasAppInstallParams &&
    !hasOAuthStateCookie
  ) {
    return NextResponse.redirect(new URL("/pipelines", req.url));
  }

  return handler(req, context);
}

export { handler as POST };