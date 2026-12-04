import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Project } from "@/models/Project";
import { requireProjectCreator } from "@/lib/requireAdmin";
import {
  GitHubApiError,
  ensureGitHubWebhook,
  getGitHubSessionToken,
  isValidGitHubSlug,
} from "@/lib/github";
import { resolvePublicJenkinsUrl } from "@/lib/jenkins";

function parseGitHubOwnerRepo(repositoryUrl?: string) {
  if (!repositoryUrl) return null;
  try {
    const parsed = new URL(repositoryUrl);
    if (!parsed.hostname.toLowerCase().includes("github.com")) return null;
    const segments = parsed.pathname
      .replace(/\.git$/, "")
      .replace(/^\/+|\/+$/g, "")
      .split("/");
    if (segments.length !== 2) return null;
    const [owner, repo] = segments;
    if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) return null;
    return { owner, repo };
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const session = await requireProjectCreator();
  if (!session) {
    return NextResponse.json(
      { error: "Pipeline creation permission required" },
      { status: 403 }
    );
  }

  const gh = await getGitHubSessionToken(req);
  if (!gh) {
    return NextResponse.json(
      {
        error:
          "GitHub account is not connected. Sign in with GitHub to sync webhooks.",
        code: "GITHUB_NOT_CONNECTED",
      },
      { status: 401 }
    );
  }

  const body = await req.json();
  const explicitUrl =
    typeof body.jenkinsPublicUrl === "string" ? body.jenkinsPublicUrl.trim() : "";
  const resolved = await resolvePublicJenkinsUrl(explicitUrl);
  if (!resolved.publicUrl) {
    return NextResponse.json(
      {
        error:
          "No active ngrok tunnel or JENKINS_PUBLIC_URL found. Start ngrok (e.g. ngrok http 8080) first.",
      },
      { status: 400 }
    );
  }

  const webhookUrl = `${resolved.publicUrl}/github-webhook/`;

  try {
    const targets: Array<{ owner: string; repo: string; projectName?: string }> = [];

    if (typeof body.owner === "string" && typeof body.repo === "string") {
      targets.push({ owner: body.owner.trim(), repo: body.repo.trim() });
    } else if (body.all) {
      await connectDB();
      const projects = await Project.find().select("name repositoryUrl");
      for (const project of projects) {
        const parsed = parseGitHubOwnerRepo(project.repositoryUrl);
        if (parsed) {
          targets.push({ ...parsed, projectName: project.name });
        }
      }
    }

    if (targets.length === 0) {
      return NextResponse.json(
        { error: "No GitHub repositories specified to sync" },
        { status: 400 }
      );
    }

    const results = [];
    for (const target of targets) {
      try {
        const outcome = await ensureGitHubWebhook({
          accessToken: gh.accessToken,
          owner: target.owner,
          repo: target.repo,
          webhookUrl,
        });
        results.push({
          repo: `${target.owner}/${target.repo}`,
          projectName: target.projectName,
          status: outcome.status,
          url: outcome.url,
        });
      } catch (error) {
        results.push({
          repo: `${target.owner}/${target.repo}`,
          projectName: target.projectName,
          status: "failed",
          error: error instanceof Error ? error.message : "Failed to sync webhook",
        });
      }
    }

    return NextResponse.json({
      success: true,
      webhookUrl,
      source: resolved.source,
      results,
    });
  } catch (error) {
    if (error instanceof GitHubApiError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Unable to sync GitHub webhooks" },
      { status: 500 }
    );
  }
}
