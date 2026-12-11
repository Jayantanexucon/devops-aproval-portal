import crypto from "node:crypto";
import { githubFetch, GitHubApiError, type GitHubRepoSummary } from "@/lib/github";

export type GitHubAppInstallation = {
  id: number;
  account: {
    login: string;
    type: string;
    avatar_url?: string;
  };
  repository_selection: "all" | "selected";
};

function normalizePrivateKey(rawKey: string) {
  let normalized = rawKey.trim().replace(/^["']|["']$/g, "");
  normalized = normalized.includes("\\n")
    ? normalized.replace(/\\n/g, "\n")
    : normalized;
  normalized = normalized.trim();

  if (!normalized.includes("-----BEGIN ")) {
    const bareBody = normalized.replace(/\s+/g, "");
    const lines = bareBody.match(/.{1,64}/g) || [bareBody];
    normalized = `-----BEGIN RSA PRIVATE KEY-----\n${lines.join("\n")}\n-----END RSA PRIVATE KEY-----\n`;
  } else if (!normalized.endsWith("\n")) {
    normalized = `${normalized}\n`;
  }

  // Jenkins github-branch-source (JWTTokenProvider) strictly requires PKCS#8 ("BEGIN PRIVATE KEY"),
  // whereas GitHub downloads PKCS#1 ("BEGIN RSA PRIVATE KEY"). Convert once via Node crypto.
  try {
    const keyObj = crypto.createPrivateKey(normalized);
    return keyObj.export({ type: "pkcs8", format: "pem" }).toString();
  } catch {
    return normalized;
  }
}

export function isGitHubAppConfigured() {
  return Boolean(
    process.env.GITHUB_APP_ID?.trim() &&
      process.env.GITHUB_APP_SLUG?.trim() &&
      process.env.GITHUB_APP_PRIVATE_KEY?.trim()
  );
}

export function getGitHubAppConfig() {
  const appId = process.env.GITHUB_APP_ID?.trim() || "";
  const slug = process.env.GITHUB_APP_SLUG?.trim() || "";
  const rawKey = process.env.GITHUB_APP_PRIVATE_KEY || "";
  if (!appId || !slug || !rawKey) {
    throw new Error(
      "GitHub App is not configured (missing GITHUB_APP_ID, GITHUB_APP_SLUG, or GITHUB_APP_PRIVATE_KEY)"
    );
  }
  return {
    appId,
    slug,
    privateKey: normalizePrivateKey(rawKey),
    installUrl: `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`,
  };
}

function base64UrlEncode(input: Buffer | string) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

export function createGitHubAppJwt() {
  const { appId, privateKey } = getGitHubAppConfig();
  const nowSeconds = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iat: nowSeconds - 60,
      exp: nowSeconds + 540,
      iss: appId,
    })
  );

  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  return `${signingInput}.${signature}`;
}

export async function listAppInstallations(): Promise<GitHubAppInstallation[]> {
  const jwt = createGitHubAppJwt();
  return githubFetch<GitHubAppInstallation[]>(
    "/app/installations?per_page=100",
    jwt
  );
}

export async function createInstallationAccessToken(installationId: number) {
  const jwt = createGitHubAppJwt();
  const data = await githubFetch<{ token: string; expires_at: string }>(
    `/app/installations/${installationId}/access_tokens`,
    jwt,
    { method: "POST" }
  );
  return {
    token: data.token,
    expiresAt: data.expires_at,
  };
}

export async function listInstallationRepositories(installationId: number): Promise<
  Array<GitHubRepoSummary & { installationId: number }>
> {
  const { token } = await createInstallationAccessToken(installationId);
  const data = await githubFetch<{
    repositories: Array<{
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
    }>;
  }>("/installation/repositories?per_page=100", token);

  return (data.repositories || []).map((raw) => ({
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
      push: raw.permissions?.push ?? true,
      pull: raw.permissions?.pull ?? true,
    },
    installationId,
  }));
}

export async function listUserAccessibleInstallations(
  userAccessToken: string,
  githubUsername?: string | null
): Promise<GitHubAppInstallation[]> {
  // 1. Native endpoint when user signed in with the GitHub App's own OAuth credentials
  try {
    const data = await githubFetch<{ installations?: GitHubAppInstallation[] }>(
      "/user/installations?per_page=100",
      userAccessToken
    );
    if (Array.isArray(data.installations)) {
      return data.installations;
    }
  } catch (error) {
    // Legacy OAuth App tokens return 404/403 on /user/installations; fall back below
    if (!(error instanceof GitHubApiError) || ![403, 404].includes(error.status)) {
      console.warn("Unable to query /user/installations:", error);
    }
  }

  // 2. Fallback for legacy OAuth App tokens: match personal username + user's orgs against App installations
  const [allInstallations, userOrgs] = await Promise.all([
    listAppInstallations(),
    githubFetch<Array<{ login: string }>>("/user/orgs?per_page=100", userAccessToken).catch(
      () => [] as Array<{ login: string }>
    ),
  ]);

  let login = githubUsername?.trim().toLowerCase() || "";
  if (!login) {
    try {
      const me = await githubFetch<{ login?: string }>("/user", userAccessToken);
      login = me.login?.trim().toLowerCase() || "";
    } catch {
      login = "";
    }
  }

  const allowedAccounts = new Set<string>([
    ...(login ? [login] : []),
    ...userOrgs.map((org) => org.login.trim().toLowerCase()),
  ]);

  return allInstallations.filter((inst) =>
    allowedAccounts.has(inst.account.login.trim().toLowerCase())
  );
}

export async function resolveInstallationTokenForRepo(
  owner: string,
  repo: string
): Promise<{ installationId: number; token: string } | null> {
  if (!isGitHubAppConfigured()) return null;

  const installations = await listAppInstallations();
  const matching = installations.find(
    (inst) => inst.account.login.toLowerCase() === owner.toLowerCase()
  );
  if (!matching) return null;

  const { token } = await createInstallationAccessToken(matching.id);
  try {
    await githubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      token
    );
    return { installationId: matching.id, token };
  } catch (error) {
    if (error instanceof GitHubApiError && [403, 404].includes(error.status)) {
      return null;
    }
    throw error;
  }
}
