import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

const GITHUB_API_BASE = "https://api.github.com";
const SLUG_PATTERN = /^[A-Za-z0-9_.-]+$/;

export class GitHubApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
  }
}

export async function githubFetch<T>(
  path: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(`${GITHUB_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    let message = `GitHub API error (${response.status})`;
    try {
      const payload = (await response.json()) as { message?: string };
      if (payload?.message) message = payload.message;
    } catch {
      // Ignore JSON parse errors on error responses
    }
    throw new GitHubApiError(message, response.status);
  }

  return (await response.json()) as T;
}

export async function getGitHubVerifiedEmails(accessToken: string): Promise<string[]> {
  try {
    const emails = await githubFetch<
      Array<{ email?: string; verified?: boolean; primary?: boolean }>
    >("/user/emails", accessToken);

    return emails
      .filter((entry) => entry.verified && typeof entry.email === "string")
      .sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)))
      .map((entry) => entry.email!.trim().toLowerCase());
  } catch (error) {
    console.error("Failed to fetch GitHub user emails:", error);
    return [];
  }
}

export async function refreshGitHubAccessToken(refreshToken: string) {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  try {
    const response = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
      cache: "no-store",
    });

    if (!response.ok) return null;

    const data = (await response.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
    };

    if (!data.access_token || data.error) return null;

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? refreshToken,
      expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
    };
  } catch (error) {
    console.error("Failed to refresh GitHub access token:", error);
    return null;
  }
}

export async function getGitHubSessionToken(req: NextRequest) {
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  if (!token?.githubAccessToken) return null;

  let accessToken = token.githubAccessToken;
  if (
    token.githubRefreshToken &&
    token.githubTokenExpiresAt &&
    Date.now() >= token.githubTokenExpiresAt - 60_000
  ) {
    const refreshed = await refreshGitHubAccessToken(token.githubRefreshToken);
    if (!refreshed) return null;
    accessToken = refreshed.accessToken;
  }

  return {
    accessToken,
    username: token.githubUsername ?? null,
  };
}

export type GitHubRepoSummary = {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  htmlUrl: string;
  cloneUrl: string;
  private: boolean;
  defaultBranch: string;
  updatedAt: string;
  description: string | null;
  permissions: {
    admin: boolean;
    push: boolean;
    pull: boolean;
  };
};

type RawGitHubRepo = {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string };
  html_url: string;
  clone_url: string;
  private: boolean;
  default_branch: string;
  updated_at: string;
  description: string | null;
  permissions?: {
    admin?: boolean;
    push?: boolean;
    pull?: boolean;
  };
};

function mapRepo(raw: RawGitHubRepo): GitHubRepoSummary {
  return {
    id: raw.id,
    name: raw.name,
    fullName: raw.full_name,
    owner: raw.owner?.login || raw.full_name.split("/")[0] || "",
    htmlUrl: raw.html_url,
    cloneUrl: raw.clone_url,
    private: Boolean(raw.private),
    defaultBranch: raw.default_branch || "main",
    updatedAt: raw.updated_at,
    description: raw.description,
    permissions: {
      admin: Boolean(raw.permissions?.admin),
      push: Boolean(raw.permissions?.push),
      pull: Boolean(raw.permissions?.pull),
    },
  };
}

export async function listUserRepos(accessToken: string): Promise<GitHubRepoSummary[]> {
  const repos = await githubFetch<RawGitHubRepo[]>(
    "/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member",
    accessToken
  );
  return repos.map(mapRepo);
}

export function isValidGitHubSlug(value: string) {
  return SLUG_PATTERN.test(value);
}

export async function inspectGitHubRepo(
  accessToken: string,
  owner: string,
  repo: string,
  options?: { isInstallationToken?: boolean }
) {
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new GitHubApiError("Invalid repository owner or name", 400);
  }

  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const rawRepo = await githubFetch<RawGitHubRepo>(repoPath, accessToken);
  const summary = mapRepo(rawRepo);

  if (options?.isInstallationToken) {
    // GitHub App installation tokens omit user-scoped `permissions` on /repos/{owner}/{repo}
    summary.permissions.push = true;
    summary.permissions.pull = true;
  }

  const branches = await githubFetch<Array<{ name: string }>>(
    `${repoPath}/branches?per_page=100`,
    accessToken
  );
  const branchNames = branches.map((b) => b.name);

  let jenkinsfile: {
    exists: boolean;
    portalAware: boolean;
    portalJobName: string | null;
    hasWebhookUrl: boolean;
    preview: string | null;
  } = {
    exists: false,
    portalAware: false,
    portalJobName: null,
    hasWebhookUrl: false,
    preview: null,
  };

  try {
    const fileData = await githubFetch<{ content?: string; encoding?: string }>(
      `${repoPath}/contents/Jenkinsfile?ref=${encodeURIComponent(summary.defaultBranch)}`,
      accessToken
    );

    const decoded =
      fileData.content && fileData.encoding === "base64"
        ? Buffer.from(fileData.content, "base64").toString("utf8")
        : "";
    const jobMatch = decoded.match(/PORTAL_JOB_NAME\s*=\s*['"]([^'"]+)['"]/);
    const hasWebhookUrl = decoded.includes("/api/jenkins/webhook");
    jenkinsfile = {
      exists: true,
      portalAware: Boolean(jobMatch && hasWebhookUrl),
      portalJobName: jobMatch?.[1] ?? null,
      hasWebhookUrl,
      preview: decoded.slice(0, 1200),
    };
  } catch (error) {
    if (!(error instanceof GitHubApiError) || error.status !== 404) {
      throw error;
    }
  }

  let hooksAccessible = false;
  let webhooks: Array<{
    id: number;
    active: boolean;
    url: string;
    events: string[];
    isJenkinsWebhook: boolean;
  }> = [];

  if (summary.permissions.admin) {
    try {
      const rawHooks = await githubFetch<
        Array<{
          id: number;
          active: boolean;
          events?: string[];
          config?: { url?: string };
        }>
      >(`${repoPath}/hooks`, accessToken);

      hooksAccessible = true;
      webhooks = rawHooks.map((hook) => {
        const url = hook.config?.url || "";
        return {
          id: hook.id,
          active: Boolean(hook.active),
          url,
          events: hook.events || [],
          isJenkinsWebhook:
            url.includes("github-webhook") ||
            url.includes("multibranch-webhook-trigger"),
        };
      });
    } catch (error) {
      if (!(error instanceof GitHubApiError) || ![403, 404].includes(error.status)) {
        throw error;
      }
    }
  }

  const requiredBranches = ["develop", "preprod", "uat", summary.defaultBranch];
  const branchStatus = [...new Set(requiredBranches)].map((branchName) => ({
    name: branchName,
    exists: branchNames.includes(branchName),
  }));

  return {
    repo: summary,
    branches: branchNames,
    branchStatus,
    jenkinsfile,
    hooksAccessible,
    webhooks,
  };
}

export async function upsertJenkinsfile({
  accessToken,
  owner,
  repo,
  branch,
  content,
  overwrite = false,
  isEmptyRepo = false,
}: {
  accessToken: string;
  owner: string;
  repo: string;
  branch: string;
  content: string;
  overwrite?: boolean;
  isEmptyRepo?: boolean;
}) {
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new GitHubApiError("Invalid repository owner or name", 400);
  }

  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  let existingSha: string | undefined;

  if (!isEmptyRepo) {
    try {
      const existing = await githubFetch<{ sha?: string }>(
        `${repoPath}/contents/Jenkinsfile?ref=${encodeURIComponent(branch)}`,
        accessToken
      );
      existingSha = existing.sha;
    } catch (error) {
      if (!(error instanceof GitHubApiError) || error.status !== 404) {
        throw error;
      }
    }
  }

  if (existingSha && !overwrite) {
    return { status: "skipped_existing" as const, sha: existingSha };
  }

  const payload: Record<string, string> = {
    message: existingSha
      ? "chore: update portal-aware Jenkinsfile"
      : "chore: add portal-aware Jenkinsfile",
    content: Buffer.from(content, "utf8").toString("base64"),
  };

  // On an empty GitHub repo (0 commits), omit `branch` so GitHub initializes the default branch
  if (!isEmptyRepo) {
    payload.branch = branch;
  }
  if (existingSha) {
    payload.sha = existingSha;
  }

  const updated = await githubFetch<{ commit?: { sha?: string } }>(
    `${repoPath}/contents/Jenkinsfile`,
    accessToken,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );

  return {
    status: existingSha ? ("updated" as const) : ("created" as const),
    commitSha: updated.commit?.sha ?? null,
  };
}

export async function ensurePromotionBranches({
  accessToken,
  owner,
  repo,
  baseBranch,
  targetBranches,
}: {
  accessToken: string;
  owner: string;
  repo: string;
  baseBranch: string;
  targetBranches: string[];
}) {
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new GitHubApiError("Invalid repository owner or name", 400);
  }

  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const [branches, baseRef] = await Promise.all([
    githubFetch<Array<{ name: string }>>(
      `${repoPath}/branches?per_page=100`,
      accessToken
    ),
    githubFetch<{ object?: { sha?: string } }>(
      `${repoPath}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
      accessToken
    ),
  ]);

  const baseSha = baseRef.object?.sha;
  if (!baseSha) {
    throw new GitHubApiError(
      `Unable to resolve base branch "${baseBranch}" commit SHA`,
      400
    );
  }

  const existingSet = new Set(branches.map((branch) => branch.name));
  const created: string[] = [];
  const existing: string[] = [];

  for (const branchName of targetBranches) {
    if (existingSet.has(branchName)) {
      existing.push(branchName);
      continue;
    }

    try {
      await githubFetch(`${repoPath}/git/refs`, accessToken, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ref: `refs/heads/${branchName}`,
          sha: baseSha,
        }),
      });
      created.push(branchName);
    } catch (error) {
      if (error instanceof GitHubApiError && error.status === 422) {
        existing.push(branchName);
      } else {
        throw error;
      }
    }
  }

  return { created, existing };
}

export function isPublicWebhookUrl(urlString: string) {
  try {
    const parsed = new URL(urlString);
    if (!["http:", "https:"].includes(parsed.protocol)) return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host !== "localhost" &&
      host !== "127.0.0.1" &&
      host !== "0.0.0.0" &&
      host !== "::1"
    );
  } catch {
    return false;
  }
}

export async function ensureGitHubWebhook({
  accessToken,
  owner,
  repo,
  webhookUrl,
  webhookSecret,
}: {
  accessToken: string;
  owner: string;
  repo: string;
  webhookUrl: string;
  webhookSecret?: string;
}) {
  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    throw new GitHubApiError("Invalid repository owner or name", 400);
  }

  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const hooks = await githubFetch<
    Array<{
      id: number;
      active: boolean;
      events?: string[];
      config?: { url?: string };
    }>
  >(`${repoPath}/hooks`, accessToken);

  const normalizedTarget = webhookUrl.replace(/\/+$/, "").toLowerCase();
  const exactHook = hooks.find((hook) => {
    const hookUrl = (hook.config?.url || "").replace(/\/+$/, "").toLowerCase();
    return hookUrl === normalizedTarget;
  });

  if (exactHook && exactHook.active) {
    return {
      status: "already_exists" as const,
      hookId: exactHook.id,
      url: exactHook.config?.url || webhookUrl,
    };
  }

  const staleJenkinsHook =
    exactHook ||
    hooks.find((hook) => {
      const hookUrl = (hook.config?.url || "").toLowerCase();
      return hookUrl.includes("/github-webhook");
    });

  if (staleJenkinsHook) {
    const updated = await githubFetch<{ id: number; config?: { url?: string } }>(
      `${repoPath}/hooks/${staleJenkinsHook.id}`,
      accessToken,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          active: true,
          events: ["push"],
          config: {
            url: webhookUrl,
            content_type: "json",
            insecure_ssl: "0",
            ...(webhookSecret ? { secret: webhookSecret } : {}),
          },
        }),
      }
    );

    return {
      status: "updated" as const,
      hookId: updated.id,
      url: updated.config?.url || webhookUrl,
    };
  }

  const created = await githubFetch<{ id: number; config?: { url?: string } }>(
    `${repoPath}/hooks`,
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "web",
        active: true,
        events: ["push"],
        config: {
          url: webhookUrl,
          content_type: "json",
          insecure_ssl: "0",
          ...(webhookSecret ? { secret: webhookSecret } : {}),
        },
      }),
    }
  );

  return {
    status: "created" as const,
    hookId: created.id,
    url: created.config?.url || webhookUrl,
  };
}
