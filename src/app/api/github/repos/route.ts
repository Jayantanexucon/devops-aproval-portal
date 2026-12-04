import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Project } from "@/models/Project";
import { requireProjectCreator } from "@/lib/requireAdmin";
import {
  GitHubApiError,
  getGitHubSessionToken,
  listUserRepos,
} from "@/lib/github";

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

  try {
    await connectDB();

    const [repos, projects] = await Promise.all([
      listUserRepos(gh.accessToken),
      Project.find().select("name repositoryUrl jenkinsJobName"),
    ]);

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

    const enriched = repos.map((repo) => {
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
