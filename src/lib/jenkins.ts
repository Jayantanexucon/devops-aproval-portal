const JENKINS_URL = process.env.JENKINS_URL!;
const JENKINS_USER = process.env.JENKINS_USER!;
const JENKINS_TOKEN = process.env.JENKINS_TOKEN!;

function authHeader() {
  const auth = Buffer.from(`${JENKINS_USER}:${JENKINS_TOKEN}`).toString("base64");
  return { Authorization: `Basic ${auth}` };
}

async function postHeaders() {
  const headers = authHeader();
  const crumbResponse = await fetch(`${JENKINS_URL}/crumbIssuer/api/json`, {
    headers,
    cache: "no-store",
  });

  if (!crumbResponse.ok) return headers;

  const crumb = await crumbResponse.json();
  return crumb.crumbRequestField && crumb.crumb
    ? { ...headers, [crumb.crumbRequestField]: crumb.crumb }
    : headers;
}

// NEW: converts "approval-spike-2-multibranch/develop" into "job/approval-spike-2-multibranch/job/develop"
function buildJobPath(jobName: string) {
  return jobName
    .split("/")
    .map((segment) => `job/${encodeURIComponent(segment)}`)
    .join("/");
}

export async function getAllJobsWithStatus() {
  const res = await fetch(`${JENKINS_URL}/api/json`, {
    headers: authHeader(),
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text();
    console.error("Jenkins error:", res.status, text.slice(0, 300));
    throw new Error(`Jenkins returned ${res.status}`);
  }

  const data = await res.json();
  return data.jobs || [];
}

export async function getJobInfo(jobName: string) {
  const res = await fetch(`${JENKINS_URL}/${buildJobPath(jobName)}/api/json`, {
    headers: authHeader(),
    cache: "no-store",
  });
  return res.json();
}

export async function checkJenkinsJob(jobName: string): Promise<{
  reachable: boolean;
  exists: boolean;
  jobClass: string | null;
}> {
  if (!JENKINS_URL || !jobName.trim()) {
    return { reachable: false, exists: false, jobClass: null };
  }

  try {
    const res = await fetch(
      `${JENKINS_URL}/${buildJobPath(jobName.trim())}/api/json?tree=_class,fullName`,
      {
        headers: authHeader(),
        cache: "no-store",
      }
    );
    if (res.status === 404) {
      return { reachable: true, exists: false, jobClass: null };
    }
    if (!res.ok) {
      return { reachable: false, exists: false, jobClass: null };
    }
    const data = (await res.json()) as { _class?: string };
    return {
      reachable: true,
      exists: true,
      jobClass: data._class ?? null,
    };
  } catch {
    return { reachable: false, exists: false, jobClass: null };
  }
}

export async function getBuildInfo(jobName: string, buildNumber: number | string, depth = 0) {
  const suffix = depth ? `?depth=${depth}` : "";
  const res = await fetch(
    `${JENKINS_URL}/${buildJobPath(jobName)}/${buildNumber}/api/json${suffix}`,
    { headers: authHeader(), cache: "no-store" }
  );
  return res.json();
}

export async function getPendingInput(jobName: string, buildNumber: number | string) {
  const data = await getBuildInfo(jobName, buildNumber, 3);
  const inputAction = data.actions?.find((a: {
    _class?: string;
    waitingForInput?: boolean;
    executions?: Array<{ id?: string; displayName?: string }>;
  }) =>
    a?._class?.includes("InputAction")
  );
  const execution = inputAction?.executions?.[0];

  return {
    waiting: inputAction?.waitingForInput ?? false,
    inputId: execution?.id ?? null,
    message: execution?.displayName ?? null,
  };
}

export async function proceedApproval(
  jobName: string,
  buildNumber: number | string,
  inputId: string
) {
  const res = await fetch(
    `${JENKINS_URL}/${buildJobPath(jobName)}/${buildNumber}/input/${inputId}/proceedEmpty`,
    { method: "POST", headers: authHeader() }
  );
  return { success: res.ok, status: res.status };
}

export async function abortApproval(
  jobName: string,
  buildNumber: number | string,
  inputId: string
) {
  const res = await fetch(
    `${JENKINS_URL}/${buildJobPath(jobName)}/${buildNumber}/input/${inputId}/abort`,
    { method: "POST", headers: authHeader() }
  );
  return { success: res.ok, status: res.status };
}

export async function triggerBuild(jobName: string, params?: Record<string, string>) {
  const query = params
    ? "?" + new URLSearchParams(params).toString()
    : "";
  const path = params ? "buildWithParameters" : "build";
  const headers = await postHeaders();
  const res = await fetch(`${JENKINS_URL}/${buildJobPath(jobName)}/${path}${query}`, {
    method: "POST",
    headers,
  });
  return { success: res.ok, status: res.status };
}

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function buildMultibranchJobXml({
  description = "",
  credentialsId,
  repoOwner,
  repository,
  repositoryUrl,
  scriptPath = "Jenkinsfile",
}: {
  description?: string;
  credentialsId: string;
  repoOwner: string;
  repository: string;
  repositoryUrl: string;
  scriptPath?: string;
}) {
  return `<?xml version="1.1" encoding="UTF-8"?>
<org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject plugin="workflow-multibranch">
  <actions/>
  <description>${escapeXml(description)}</description>
  <properties/>
  <folderViews class="jenkins.branch.MultiBranchProjectViewHolder" plugin="branch-api">
    <owner class="org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject" reference="../.."/>
  </folderViews>
  <healthMetrics/>
  <icon class="jenkins.branch.MetadataActionFolderIcon" plugin="branch-api">
    <owner class="org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject" reference="../.."/>
  </icon>
  <orphanedItemStrategy class="com.cloudbees.hudson.plugins.folder.computed.DefaultOrphanedItemStrategy" plugin="cloudbees-folder">
    <pruneDeadBranches>true</pruneDeadBranches>
    <daysToKeep>-1</daysToKeep>
    <numToKeep>-1</numToKeep>
    <abortBuilds>false</abortBuilds>
  </orphanedItemStrategy>
  <triggers>
    <com.cloudbees.hudson.plugins.folder.computed.PeriodicFolderTrigger plugin="cloudbees-folder">
      <spec>H H/4 * * *</spec>
      <interval>86400000</interval>
    </com.cloudbees.hudson.plugins.folder.computed.PeriodicFolderTrigger>
  </triggers>
  <disabled>false</disabled>
  <sources class="jenkins.branch.MultiBranchProject$BranchSourceList" plugin="branch-api">
    <data>
      <jenkins.branch.BranchSource>
        <source class="org.jenkinsci.plugins.github_branch_source.GitHubSCMSource" plugin="github-branch-source">
          <id>1</id>
          <apiUri>https://api.github.com</apiUri>
          <credentialsId>${escapeXml(credentialsId)}</credentialsId>
          <repoOwner>${escapeXml(repoOwner)}</repoOwner>
          <repository>${escapeXml(repository)}</repository>
          <repositoryUrl>${escapeXml(repositoryUrl)}</repositoryUrl>
          <traits>
            <org.jenkinsci.plugins.github__branch__source.BranchDiscoveryTrait>
              <strategyId>1</strategyId>
            </org.jenkinsci.plugins.github__branch__source.BranchDiscoveryTrait>
            <org.jenkinsci.plugins.github__branch__source.OriginPullRequestDiscoveryTrait>
              <strategyId>2</strategyId>
            </org.jenkinsci.plugins.github__branch__source.OriginPullRequestDiscoveryTrait>
            <org.jenkinsci.plugins.github__branch__source.ForkPullRequestDiscoveryTrait>
              <strategyId>2</strategyId>
              <trust class="org.jenkinsci.plugins.github_branch_source.ForkPullRequestDiscoveryTrait$TrustPermission"/>
            </org.jenkinsci.plugins.github__branch__source.ForkPullRequestDiscoveryTrait>
          </traits>
        </source>
        <strategy class="jenkins.branch.DefaultBranchPropertyStrategy">
          <properties class="empty-list"/>
        </strategy>
      </jenkins.branch.BranchSource>
    </data>
    <owner class="org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject" reference="../.."/>
  </sources>
  <factory class="org.jenkinsci.plugins.workflow.multibranch.WorkflowBranchProjectFactory">
    <owner class="org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject" reference="../.."/>
    <scriptPath>${escapeXml(scriptPath)}</scriptPath>
  </factory>
</org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject>`;
}

export function getGitHubAppCredentialId(owner: string) {
  const safeOwner = owner
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, "-");
  return `github-app-${safeOwner}`;
}

export async function ensureGitHubAppCredentialInJenkins({
  owner,
  appId,
  privateKey,
}: {
  owner: string;
  appId: string;
  privateKey: string;
}): Promise<{ credId: string; status: "created" | "updated" | "already_exists" }> {
  const credId = getGitHubAppCredentialId(owner);

  const xml = `<?xml version='1.1' encoding='UTF-8'?>
<org.jenkinsci.plugins.github__branch__source.GitHubAppCredentials plugin="github-branch-source">
  <scope>GLOBAL</scope>
  <id>${escapeXml(credId)}</id>
  <description>${escapeXml(`GitHub App credential for ${owner} (managed by DevOps Approval Portal)`)}</description>
  <owner>${escapeXml(owner)}</owner>
  <appID>${escapeXml(appId)}</appID>
  <privateKey>${escapeXml(privateKey)}</privateKey>
  <apiUri>https://api.github.com</apiUri>
</org.jenkinsci.plugins.github__branch__source.GitHubAppCredentials>`;

  const checkRes = await fetch(
    `${JENKINS_URL}/credentials/store/system/domain/_/credential/${encodeURIComponent(credId)}/api/json`,
    {
      headers: authHeader(),
      cache: "no-store",
    }
  );

  const headers = await postHeaders();

  if (checkRes.ok) {
    // Keep existing Jenkins credential synchronized with the normalized PKCS#8 private key & appID
    const updateRes = await fetch(
      `${JENKINS_URL}/credentials/store/system/domain/_/credential/${encodeURIComponent(credId)}/config.xml`,
      {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/xml",
        },
        body: xml,
      }
    );
    if (updateRes.ok) {
      return { credId, status: "updated" };
    }
    return { credId, status: "already_exists" };
  }

  const createRes = await fetch(
    `${JENKINS_URL}/credentials/store/system/domain/_/createCredentials`,
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/xml",
      },
      body: xml,
    }
  );

  if (!createRes.ok) {
    const body = await createRes.text();
    throw new Error(
      `Jenkins rejected GitHub App credential (${createRes.status}): ${body.slice(0, 240)}`
    );
  }

  return { credId, status: "created" };
}

export async function createMultibranchJob({
  jobName,
  repoOwner,
  repository,
  repositoryUrl,
  description = "",
  credentialsId = process.env.JENKINS_GITHUB_CREDENTIALS_ID || "github-pat",
}: {
  jobName: string;
  repoOwner: string;
  repository: string;
  repositoryUrl: string;
  description?: string;
  credentialsId?: string;
}): Promise<{ status: "created" | "already_exists" | "updated_credentials" }> {
  const existing = await checkJenkinsJob(jobName);
  if (!existing.reachable) {
    throw new Error("Jenkins server is unreachable");
  }
  if (existing.exists) {
    // Update credentialsId if job exists and currently points to a different credential
    const configRes = await fetch(
      `${JENKINS_URL}/${buildJobPath(jobName)}/config.xml`,
      { headers: authHeader(), cache: "no-store" }
    );
    if (configRes.ok) {
      const currentXml = await configRes.text();
      const updatedXml = currentXml.replace(
        /<credentialsId>[^<]*<\/credentialsId>/,
        `<credentialsId>${escapeXml(credentialsId)}</credentialsId>`
      );
      if (updatedXml !== currentXml) {
        const headers = await postHeaders();
        const postRes = await fetch(
          `${JENKINS_URL}/${buildJobPath(jobName)}/config.xml`,
          {
            method: "POST",
            headers: {
              ...headers,
              "Content-Type": "application/xml",
            },
            body: updatedXml,
          }
        );
        if (postRes.ok) {
          return { status: "updated_credentials" };
        }
      }
    }
    return { status: "already_exists" };
  }

  const xml = buildMultibranchJobXml({
    description,
    credentialsId,
    repoOwner,
    repository,
    repositoryUrl,
  });

  const headers = await postHeaders();
  const res = await fetch(
    `${JENKINS_URL}/createItem?name=${encodeURIComponent(jobName)}`,
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/xml",
      },
      body: xml,
    }
  );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jenkins rejected job creation (${res.status}): ${body.slice(0, 240)}`);
  }

  return { status: "created" };
}

export async function scanMultibranchJob(jobName: string) {
  const headers = await postHeaders();
  const res = await fetch(`${JENKINS_URL}/${buildJobPath(jobName)}/build`, {
    method: "POST",
    headers,
  });
  return { success: res.ok, status: res.status };
}

function isPublicUrl(urlString: string) {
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

export async function resolvePublicJenkinsUrl(explicitUrl?: string): Promise<{
  publicUrl: string | null;
  source: "custom" | "env" | "ngrok" | "none";
}> {
  const trimmedCustom = explicitUrl?.trim().replace(/\/+$/, "") || "";
  if (trimmedCustom && isPublicUrl(trimmedCustom)) {
    return { publicUrl: trimmedCustom, source: "custom" };
  }

  const envUrl = process.env.JENKINS_PUBLIC_URL?.trim().replace(/\/+$/, "") || "";
  if (envUrl && isPublicUrl(envUrl)) {
    return { publicUrl: envUrl, source: "env" };
  }

  // Auto-detect active local ngrok tunnel pointing to Jenkins port
  try {
    const jenkinsPort = (() => {
      try {
        const parsed = new URL(JENKINS_URL || "http://localhost:8080");
        return parsed.port || (parsed.protocol === "https:" ? "443" : "80");
      } catch {
        return "8080";
      }
    })();

    const ngrokRes = await fetch("http://127.0.0.1:4040/api/tunnels", {
      cache: "no-store",
      signal: AbortSignal.timeout(1200),
    });

    if (ngrokRes.ok) {
      const data = (await ngrokRes.json()) as {
        tunnels?: Array<{
          public_url?: string;
          proto?: string;
          config?: { addr?: string };
        }>;
      };
      const tunnels = data.tunnels || [];
      const httpsTunnels = tunnels.filter(
        (tunnel) =>
          typeof tunnel.public_url === "string" &&
          tunnel.public_url.startsWith("https://")
      );
      const matchingPort = httpsTunnels.find((tunnel) =>
        tunnel.config?.addr?.includes(`:${jenkinsPort}`)
      );
      const chosen = matchingPort || httpsTunnels[0];
      if (chosen?.public_url) {
        return {
          publicUrl: chosen.public_url.replace(/\/+$/, ""),
          source: "ngrok",
        };
      }
    }
  } catch {
    // ngrok agent is not running locally; ignore silently
  }

  return { publicUrl: null, source: "none" };
}