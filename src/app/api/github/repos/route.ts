import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Project } from "@/models/Project";
import { requireProjectCreator } from "@/lib/requireAdmin";
import {
  GitHubApiError,
  getGitHubSessionToken,
  listUserRepos,
  type GitHubRepoSummary,
} from "@/lib/github";
import {
  getGitHubAppConfig,
  isGitHubAppConfigured,
  listInstallationRepositories,
  listUserAccessibleInstallations,
} from "@/lib/githubApp";

function normalizeRepoKey(url?: string) {
  if (!url) return "";
  return url
    .trim()
    .toLowerCase()
    .replace(/\.git$/, "")
    .replace(/\/+$/, "");
}

export async function GET(req: NextRequest) {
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
          "GitHub account is not connected. Sign in with GitHub to browse your repositories.",
        code: "GITHUB_NOT_CONNECTED",
      },
      { status: 401 }
    );
  }

  const appConfigured = isGitHubAppConfigured();
  const appConfig = appConfigured ? getGitHubAppConfig() : null;

  try {
    await connectDB();

    const [oauthRepos, projects, accessibleInstallations] = await Promise.all([
      listUserRepos(gh.accessToken),
      Project.find().select("name repositoryUrl jenkinsJobName"),
      appConfigured
        ? listUserAccessibleInstallations(gh.accessToken, gh.username).catch(
            (err) => {
              console.warn("Unable to load GitHub App installations:", err);
              return [];
            }
          )
        : Promise.resolve([]),
    ]);

    const installationRepoMap = new Map<
      string,
      GitHubRepoSummary & { installationId: number }
    >();

    if (accessibleInstallations.length > 0) {
      const repoLists = await Promise.all(
        accessibleInstallations.map((inst) =>
          listInstallationRepositories(inst.id).catch((err) => {
            console.warn(
              `Unable to list repos for GitHub App installation ${inst.id}:`,
              err
            );
            return [];
          })
        )
      );
      for (const list of repoLists) {
        for (const repo of list) {
          installationRepoMap.set(repo.fullName.toLowerCase(), repo);
        }
      }
    }

    const mergedByFullName = new Map<
      string,
      GitHubRepoSummary & {
        connectionMode: "github_app" | "oauth";
        installationId: number | null;
      }
    >();

    for (const appRepo of installationRepoMap.values()) {
      mergedByFullName.set(appRepo.fullName.toLowerCase(), {
        ...appRepo,
        connectionMode: "github_app",
        installationId: appRepo.installationId,
      });
    }

    for (const oauthRepo of oauthRepos) {
      const key = oauthRepo.fullName.toLowerCase();
      const existing = mergedByFullName.get(key);
      if (existing) {
        // Preserve user's admin/push flags from OAuth alongside App installation info
        mergedByFullName.set(key, {
          ...existing,
          permissions: {
            admin: oauthRepo.permissions.admin || existing.permissions.admin,
            push: oauthRepo.permissions.push || existing.permissions.push,
            pull: oauthRepo.permissions.pull || existing.permissions.pull,
          },
        });
      } else {
        mergedByFullName.set(key, {
          ...oauthRepo,
          connectionMode: "oauth",
          installationId: null,
        });
      }
    }

    const projectByRepoUrl = new Map<
      string,
      { _id: string; name: string; jenkinsJobName: string }
    >();
    for (const project of projects) {
      const key = normalizeRepoKey(project.repositoryUrl);
      if (key) {
        projectByRepoUrl.set(key, {
          _id: project._id.toString(),
          name: project.name,
          jenkinsJobName: project.jenkinsJobName,
        });
      }
    }

    const enriched = [...mergedByFullName.values()]
      .sort((a, b) => {
        if (a.connectionMode !== b.connectionMode) {
          return a.connectionMode === "github_app" ? -1 : 1;
        }
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      })
      .map((repo) => {
        const linkedProject =
          projectByRepoUrl.get(normalizeRepoKey(repo.htmlUrl)) ||
          projectByRepoUrl.get(normalizeRepoKey(repo.cloneUrl)) ||
          null;
        return {
          ...repo,
          linkedProject,
        };
      });

    return NextResponse.json({
      username: gh.username,
      githubApp: appConfig
        ? {
            configured: true,
            slug: appConfig.slug,
            installUrl: appConfig.installUrl,
            installationCount: accessibleInstallations.length,
          }
        : {
            configured: false,
            slug: null,
            installUrl: null,
            installationCount: 0,
          },
      repos: enriched,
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

    console.error("Error listing GitHub repositories:", error);
    return NextResponse.json(
      { error: "Unable to load GitHub repositories" },
      { status: 500 }
    );
  }
}
