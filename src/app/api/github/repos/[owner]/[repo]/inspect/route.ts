import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Project } from "@/models/Project";
import { requireProjectCreator } from "@/lib/requireAdmin";
import {
  GitHubApiError,
  getGitHubSessionToken,
  inspectGitHubRepo,
} from "@/lib/github";
import {
  getGitHubAppConfig,
  isGitHubAppConfigured,
  resolveInstallationTokenForRepo,
} from "@/lib/githubApp";
import { checkJenkinsJob } from "@/lib/jenkins";

function normalizeRepoKey(url?: string) {
  if (!url) return "";
  return url
    .trim()
    .toLowerCase()
    .replace(/\.git$/, "")
    .replace(/\/+$/, "");
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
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
          "GitHub account is not connected. Sign in with GitHub to inspect repositories.",
        code: "GITHUB_NOT_CONNECTED",
      },
      { status: 401 }
    );
  }

  const { owner, repo } = await params;
  const requestedJobName =
    req.nextUrl.searchParams.get("jobName")?.trim() || repo;

  try {
    await connectDB();

    const appConfigured = isGitHubAppConfigured();
    const appInstallation = appConfigured
      ? await resolveInstallationTokenForRepo(owner, repo).catch((err) => {
          console.error(
            `GitHub App installation inspection failed for ${owner}/${repo}:`,
            err
          );
          return null;
        })
      : null;

    const tokenToUse = appInstallation?.token || gh.accessToken;

    const [inspection, jenkinsStatus, existingProjects] = await Promise.all([
      inspectGitHubRepo(tokenToUse, owner, repo, {
        isInstallationToken: Boolean(appInstallation),
      }),
      checkJenkinsJob(requestedJobName),
      Project.find().select("name repositoryUrl jenkinsJobName"),
    ]);

    const repoKeys = new Set([
      normalizeRepoKey(inspection.repo.htmlUrl),
      normalizeRepoKey(inspection.repo.cloneUrl),
    ]);

    const linkedByRepo =
      existingProjects.find((project) =>
        repoKeys.has(normalizeRepoKey(project.repositoryUrl))
      ) || null;

    const conflictByJobName =
      existingProjects.find(
        (project) =>
          project.jenkinsJobName?.toLowerCase() === requestedJobName.toLowerCase()
      ) || null;

    const appConfig = appConfigured ? getGitHubAppConfig() : null;

    return NextResponse.json({
      ...inspection,
      requestedJobName,
      githubApp: {
        configured: appConfigured,
        installed: Boolean(appInstallation),
        installationId: appInstallation?.installationId ?? null,
        installUrl: appConfig?.installUrl ?? null,
      },
      jenkins: jenkinsStatus,
      portal: {
        linkedProject: linkedByRepo
          ? {
              _id: linkedByRepo._id.toString(),
              name: linkedByRepo.name,
              jenkinsJobName: linkedByRepo.jenkinsJobName,
            }
          : null,
        jobNameInUse: conflictByJobName
          ? {
              _id: conflictByJobName._id.toString(),
              name: conflictByJobName.name,
              jenkinsJobName: conflictByJobName.jenkinsJobName,
            }
          : null,
      },
    });
  } catch (error) {
    if (error instanceof GitHubApiError) {
      return NextResponse.json(
        {
          error:
            error.status === 401
              ? "Your GitHub session has expired. Please sign in with GitHub again."
              : error.message,
          code: error.status === 401 ? "GITHUB_TOKEN_EXPIRED" : "GITHUB_API_ERROR",
        },
        { status: error.status }
      );
    }

    console.error("Error inspecting GitHub repository:", error);
    return NextResponse.json(
      { error: "Unable to inspect repository" },
      { status: 500 }
    );
  }
}
