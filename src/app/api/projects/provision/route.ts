import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Project } from "@/models/Project";
import { requireProjectCreator } from "@/lib/requireAdmin";
import {
  GitHubApiError,
  ensureGitHubWebhook,
  ensurePromotionBranches,
  getGitHubSessionToken,
  inspectGitHubRepo,
  isValidGitHubSlug,
  upsertJenkinsfile,
} from "@/lib/github";
import {
  getGitHubAppConfig,
  isGitHubAppConfigured,
  resolveInstallationTokenForRepo,
} from "@/lib/githubApp";
import {
  checkJenkinsJob,
  createMultibranchJob,
  ensureGitHubAppCredentialInJenkins,
  resolvePublicJenkinsUrl,
  scanMultibranchJob,
} from "@/lib/jenkins";
import {
  generatePortalJenkinsfile,
  isValidJobName,
} from "@/lib/jenkinsfileTemplate";

type ProvisionStep = {
  id: string;
  label: string;
  status: "done" | "skipped" | "warning" | "failed";
  detail: string;
};

function normalizeRepoKey(url?: string) {
  if (!url) return "";
  return url
    .trim()
    .toLowerCase()
    .replace(/\.git$/, "")
    .replace(/\/+$/, "");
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
          "GitHub account is not connected. Sign in with GitHub to provision pipelines.",
        code: "GITHUB_NOT_CONNECTED",
      },
      { status: 401 }
    );
  }

  const body = await req.json();
  const owner = typeof body.owner === "string" ? body.owner.trim() : "";
  const repo = typeof body.repo === "string" ? body.repo.trim() : "";
  const projectName =
    typeof body.projectName === "string" ? body.projectName.trim() : "";
  const jenkinsJobName =
    typeof body.jenkinsJobName === "string" ? body.jenkinsJobName.trim() : "";

  const commitJenkinsfile = body.commitJenkinsfile !== false;
  const overwriteJenkinsfile = Boolean(body.overwriteJenkinsfile);
  const createMissingBranches = body.createMissingBranches !== false;
  const createJenkinsJob = body.createJenkinsJob !== false;
  const createWebhook = body.createWebhook !== false;
  const jenkinsPublicUrl =
    typeof body.jenkinsPublicUrl === "string" ? body.jenkinsPublicUrl.trim() : "";
  const portalWebhookBaseUrl =
    typeof body.portalWebhookBaseUrl === "string" && body.portalWebhookBaseUrl.trim()
      ? body.portalWebhookBaseUrl.trim()
      : process.env.NEXTAUTH_URL || "http://localhost:3000";

  if (!isValidGitHubSlug(owner) || !isValidGitHubSlug(repo)) {
    return NextResponse.json(
      { error: "Valid GitHub owner and repository name are required" },
      { status: 400 }
    );
  }

  if (!projectName || !jenkinsJobName || !isValidJobName(jenkinsJobName)) {
    return NextResponse.json(
      {
        error:
          "Project name and a valid Jenkins job name (letters, numbers, ., _, -) are required",
      },
      { status: 400 }
    );
  }

  const steps: ProvisionStep[] = [];

  try {
    await connectDB();

    const appConfigured = isGitHubAppConfigured();
    const appInstallation = appConfigured
      ? await resolveInstallationTokenForRepo(owner, repo).catch((err) => {
          console.error(
            `GitHub App installation resolution failed for ${owner}/${repo}:`,
            err
          );
          return null;
        })
      : null;

    const githubToken = appInstallation?.token || gh.accessToken;

    const inspection = await inspectGitHubRepo(githubToken, owner, repo, {
      isInstallationToken: Boolean(appInstallation),
    });
    const repoSummary = inspection.repo;
    const defaultBranch = repoSummary.defaultBranch || "main";
    const isEmptyRepo = inspection.branches.length === 0;

    if (isEmptyRepo && createMissingBranches && !commitJenkinsfile) {
      return NextResponse.json(
        {
          error:
            "This repository has 0 commits. Keep 'Commit portal Jenkinsfile' checked so the default branch is initialized before creating develop, preprod, and uat.",
        },
        { status: 400 }
      );
    }

    const existingProjects = await Project.find().select(
      "name repositoryUrl jenkinsJobName"
    );
    const repoKeys = new Set([
      normalizeRepoKey(repoSummary.htmlUrl),
      normalizeRepoKey(repoSummary.cloneUrl),
    ]);
    const linkedProject =
      existingProjects.find((project) =>
        repoKeys.has(normalizeRepoKey(project.repositoryUrl))
      ) || null;
    const conflictingJobProject =
      existingProjects.find(
        (project) =>
          project.jenkinsJobName?.toLowerCase() === jenkinsJobName.toLowerCase() &&
          (!linkedProject || project._id.toString() !== linkedProject._id.toString())
      ) || null;

    if (conflictingJobProject) {
      return NextResponse.json(
        {
          error: `Jenkins job name "${jenkinsJobName}" is already used by project "${conflictingJobProject.name}".`,
        },
        { status: 409 }
      );
    }

    // 0. Ensure Jenkins credential (GitHub App per-owner credential if installed, else fallback)
    let jenkinsCredentialsId =
      process.env.JENKINS_GITHUB_CREDENTIALS_ID || "github-pat";

    if (appInstallation) {
      const appConfig = getGitHubAppConfig();
      const credResult = await ensureGitHubAppCredentialInJenkins({
        owner,
        appId: appConfig.appId,
        privateKey: appConfig.privateKey,
      });
      jenkinsCredentialsId = credResult.credId;

      steps.push({
        id: "githubAppAuth",
        label: "GitHub App Credential",
        status:
          credResult.status === "created" || credResult.status === "updated"
            ? "done"
            : "skipped",
        detail:
          credResult.status === "created"
            ? `Created Jenkins GitHub App credential "${credResult.credId}" for ${owner}.`
            : credResult.status === "updated"
              ? `Updated Jenkins GitHub App credential "${credResult.credId}" for ${owner}.`
              : `Using Jenkins GitHub App credential "${credResult.credId}" for ${owner}.`,
      });
    } else if (appConfigured) {
      steps.push({
        id: "githubAppAuth",
        label: "GitHub App Credential",
        status: "warning",
        detail: `GitHub App is not installed on ${owner}/${repo} yet; falling back to "${jenkinsCredentialsId}". Install the GitHub App on this repository for seamless push/status access.`,
      });
    }

    // 1. Commit portal-aware Jenkinsfile
    if (commitJenkinsfile) {
      if (!repoSummary.permissions.push) {
        steps.push({
          id: "jenkinsfile",
          label: "Jenkinsfile",
          status: "failed",
          detail:
            "Push permission is required on this GitHub repository to commit Jenkinsfile.",
        });
        return NextResponse.json(
          {
            error: "Missing push permission on repository to commit Jenkinsfile.",
            steps,
          },
          { status: 403 }
        );
      }

      const jenkinsfileContent = generatePortalJenkinsfile({
        jenkinsJobName,
        portalBaseUrl: portalWebhookBaseUrl,
        gitCredentialsId: jenkinsCredentialsId,
        prodBranch: defaultBranch,
      });

      const jfResult = await upsertJenkinsfile({
        accessToken: githubToken,
        owner,
        repo,
        branch: defaultBranch,
        content: jenkinsfileContent,
        overwrite: overwriteJenkinsfile,
        isEmptyRepo,
      });

      steps.push({
        id: "jenkinsfile",
        label: "Jenkinsfile",
        status: jfResult.status === "skipped_existing" ? "skipped" : "done",
        detail:
          jfResult.status === "created"
            ? `Committed portal-aware Jenkinsfile to ${defaultBranch}.`
            : jfResult.status === "updated"
              ? `Updated Jenkinsfile on ${defaultBranch}.`
              : `Kept existing Jenkinsfile on ${defaultBranch}.`,
      });
    } else {
      steps.push({
        id: "jenkinsfile",
        label: "Jenkinsfile",
        status: "skipped",
        detail: "Skipped committing Jenkinsfile.",
      });
    }

    // 2. Create missing promotion branches (after Jenkinsfile commit so branches inherit it)
    if (createMissingBranches) {
      if (!repoSummary.permissions.push) {
        steps.push({
          id: "branches",
          label: "Promotion Branches",
          status: "warning",
          detail: "Skipped creating missing branches (push permission required).",
        });
      } else {
        const branchTargets = ["develop", "preprod", "uat"].filter(
          (branch) => branch !== defaultBranch
        );
        const branchResult = await ensurePromotionBranches({
          accessToken: githubToken,
          owner,
          repo,
          baseBranch: defaultBranch,
          targetBranches: branchTargets,
        });

        steps.push({
          id: "branches",
          label: "Promotion Branches",
          status: "done",
          detail:
            branchResult.created.length > 0
              ? `Created ${branchResult.created.join(", ")} from ${defaultBranch}.`
              : `All promotion branches (${branchResult.existing.join(", ")}) already exist.`,
        });
      }
    } else {
      steps.push({
        id: "branches",
        label: "Promotion Branches",
        status: "skipped",
        detail: "Skipped branch creation.",
      });
    }

    // 3. Create Jenkins Multibranch Pipeline job (or update credentialsId if upgraded to GitHub App)
    if (createJenkinsJob) {
      const jenkinsResult = await createMultibranchJob({
        jobName: jenkinsJobName,
        repoOwner: owner,
        repository: repo,
        repositoryUrl: repoSummary.cloneUrl,
        description: `Managed by Nexucon DevOps Approval Portal (${projectName})`,
        credentialsId: jenkinsCredentialsId,
      });

      steps.push({
        id: "jenkinsJob",
        label: "Jenkins Multibranch Job",
        status: jenkinsResult.status === "already_exists" ? "skipped" : "done",
        detail:
          jenkinsResult.status === "created"
            ? `Created WorkflowMultiBranchProject "${jenkinsJobName}" on Jenkins (${jenkinsCredentialsId}).`
            : jenkinsResult.status === "updated_credentials"
              ? `Updated Jenkins job "${jenkinsJobName}" to use "${jenkinsCredentialsId}".`
              : `Jenkins job "${jenkinsJobName}" already exists.`,
      });
    } else {
      steps.push({
        id: "jenkinsJob",
        label: "Jenkins Multibranch Job",
        status: "skipped",
        detail: "Skipped Jenkins job creation.",
      });
    }

    // 4. Webhook handling
    if (appInstallation) {
      steps.push({
        id: "webhook",
        label: "GitHub Webhook",
        status: "done",
        detail:
          "Covered by your GitHub App’s central webhook URL (ensure the GitHub App Webhook URL points to <jenkins-url>/github-webhook/).",
      });
    } else if (createWebhook) {
      const resolvedTunnel = await resolvePublicJenkinsUrl(jenkinsPublicUrl);

      if (!resolvedTunnel.publicUrl) {
        steps.push({
          id: "webhook",
          label: "GitHub Webhook",
          status: "skipped",
          detail:
            "No active ngrok tunnel or JENKINS_PUBLIC_URL found (GitHub webhooks cannot target localhost). Start ngrok http 8080 and click Sync Webhook, or use Scan Jenkins Branches.",
        });
      } else if (!repoSummary.permissions.admin) {
        steps.push({
          id: "webhook",
          label: "GitHub Webhook",
          status: "warning",
          detail:
            "Repo admin permission is required to register GitHub webhooks automatically.",
        });
      } else {
        const hookUrl = `${resolvedTunnel.publicUrl}/github-webhook/`;
        const hookResult = await ensureGitHubWebhook({
          accessToken: gh.accessToken,
          owner,
          repo,
          webhookUrl: hookUrl,
        });

        steps.push({
          id: "webhook",
          label: "GitHub Webhook",
          status: hookResult.status === "already_exists" ? "skipped" : "done",
          detail:
            hookResult.status === "created"
              ? `Registered GitHub webhook (${resolvedTunnel.source}) → ${hookResult.url}`
              : hookResult.status === "updated"
                ? `Updated GitHub webhook (${resolvedTunnel.source}) → ${hookResult.url}`
                : `GitHub webhook already active → ${hookResult.url}`,
        });
      }
    } else {
      steps.push({
        id: "webhook",
        label: "GitHub Webhook",
        status: "skipped",
        detail: "Skipped GitHub webhook registration.",
      });
    }

    // 5. Trigger initial branch scan if Jenkins job exists
    const jobCheck = await checkJenkinsJob(jenkinsJobName);
    if (jobCheck.exists) {
      const scanResult = await scanMultibranchJob(jenkinsJobName);
      steps.push({
        id: "jenkinsScan",
        label: "Initial Branch Scan",
        status: scanResult.success ? "done" : "warning",
        detail: scanResult.success
          ? `Triggered branch indexing on "${jenkinsJobName}".`
          : `Jenkins scan returned HTTP ${scanResult.status}.`,
      });
    } else {
      steps.push({
        id: "jenkinsScan",
        label: "Initial Branch Scan",
        status: "skipped",
        detail: `Jenkins job "${jenkinsJobName}" was not found to scan.`,
      });
    }

    // 6. Save or return portal Project record
    let savedProject = linkedProject
      ? await Project.findById(linkedProject._id)
      : null;

    if (!savedProject) {
      savedProject = await Project.create({
        name: projectName,
        repositoryUrl: repoSummary.htmlUrl,
        jenkinsJobName,
        branchMap: {
          feature: "feature/*",
          dev: "develop",
          preprod: "preprod",
          uat: "uat",
          prod: defaultBranch,
        },
        team: [],
        createdBy: session.user.email || undefined,
      });

      steps.push({
        id: "portalProject",
        label: "Portal Project Record",
        status: "done",
        detail: `Saved project "${savedProject.name}" in portal database.`,
      });
    } else {
      steps.push({
        id: "portalProject",
        label: "Portal Project Record",
        status: "skipped",
        detail: `Already registered in portal as "${savedProject.name}".`,
      });
    }

    return NextResponse.json({
      success: true,
      project: savedProject,
      steps,
    });
  } catch (error) {
    if (error instanceof GitHubApiError) {
      const needsAppInstallHint =
        error.status === 403 && isGitHubAppConfigured()
          ? `GitHub denied access to ${owner}/${repo} (403: ${error.message}). Install the GitHub App on "${owner}/${repo}" (click "Install on repo" or "Manage GitHub App Repos") so the portal has permission to commit Jenkinsfiles, create branches, and update statuses.`
          : error.message;
      return NextResponse.json(
        {
          error:
            error.status === 401
              ? "Your GitHub session has expired. Please sign in with GitHub again."
              : needsAppInstallHint,
          code: error.status === 401 ? "GITHUB_TOKEN_EXPIRED" : "GITHUB_API_ERROR",
          steps,
        },
        { status: error.status }
      );
    }

    console.error("Provisioning error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Pipeline provisioning failed",
        steps,
      },
      { status: 500 }
    );
  }
}
