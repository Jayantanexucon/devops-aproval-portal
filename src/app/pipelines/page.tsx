"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { signIn, useSession } from "next-auth/react";
import AppHeader from "@/components/AppHeader";

type LinkedProject = {
  _id: string;
  name: string;
  jenkinsJobName: string;
};

type RepoSummary = {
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
  connectionMode?: "github_app" | "oauth";
  installationId?: number | null;
  linkedProject: LinkedProject | null;
};

type GitHubAppMeta = {
  configured: boolean;
  slug: string | null;
  installUrl: string | null;
  installationCount: number;
};

type RepoInspection = {
  repo: RepoSummary;
  branches: string[];
  branchStatus: Array<{ name: string; exists: boolean }>;
  jenkinsfile: {
    exists: boolean;
    portalAware: boolean;
    portalJobName: string | null;
    hasWebhookUrl: boolean;
    preview: string | null;
  };
  hooksAccessible: boolean;
  webhooks: Array<{
    id: number;
    active: boolean;
    url: string;
    events: string[];
    isJenkinsWebhook: boolean;
  }>;
  requestedJobName: string;
  githubApp?: {
    configured: boolean;
    installed: boolean;
    installationId: number | null;
    installUrl: string | null;
  };
  jenkins: {
    reachable: boolean;
    exists: boolean;
    jobClass: string | null;
  };
  portal: {
    linkedProject: LinkedProject | null;
    jobNameInUse: LinkedProject | null;
  };
};

type ProvisionStep = {
  id: string;
  label: string;
  status: "done" | "skipped" | "warning" | "failed";
  detail: string;
};

const STEP_BADGE: Record<ProvisionStep["status"], string> = {
  done: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
  skipped:
    "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
  warning:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
  failed:
    "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300",
};

const PAGE_SHELL =
  "min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.10),_transparent_32%),radial-gradient(circle_at_top_right,_rgba(99,102,241,0.10),_transparent_30%),linear-gradient(180deg,_#f8fafc_0%,_#f1f5f9_100%)] px-4 py-6 text-slate-900 sm:px-6 lg:px-8 dark:bg-[radial-gradient(circle_at_top_left,_rgba(34,211,238,0.09),_transparent_30%),radial-gradient(circle_at_top_right,_rgba(99,102,241,0.09),_transparent_28%),linear-gradient(180deg,_#060b14_0%,_#0b1220_100%)] dark:text-slate-100";

export default function PipelinesPage() {
  const { data: session, status } = useSession();
  const canCreateProject = Boolean(
    session?.user?.isAdmin || session?.user?.canCreateProject
  );

  const [githubUsername, setGithubUsername] = useState<string | null>(null);
  const [githubAppInfo, setGithubAppInfo] = useState<GitHubAppMeta | null>(null);
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(true);
  const [githubNeedsAuth, setGithubNeedsAuth] = useState(false);

  const [repoSearch, setRepoSearch] = useState("");
  const [repoFilter, setRepoFilter] = useState<"all" | "admin" | "private" | "linked">("all");
  const [selectedRepoFullName, setSelectedRepoFullName] = useState<string | null>(null);

  const [jobNameInput, setJobNameInput] = useState("");
  const [projectNameInput, setProjectNameInput] = useState("");
  const [inspection, setInspection] = useState<RepoInspection | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [showJenkinsfilePreview, setShowJenkinsfilePreview] = useState(false);

  const [commitJenkinsfile, setCommitJenkinsfile] = useState(true);
  const [overwriteJenkinsfile, setOverwriteJenkinsfile] = useState(false);
  const [createMissingBranches, setCreateMissingBranches] = useState(true);
  const [createJenkinsJob, setCreateJenkinsJob] = useState(true);
  const [createWebhook, setCreateWebhook] = useState(true);
  const [jenkinsPublicUrl, setJenkinsPublicUrl] = useState("");
  const [showCustomUrl, setShowCustomUrl] = useState(false);
  const [tunnelInfo, setTunnelInfo] = useState<{
    publicUrl: string | null;
    webhookEndpoint: string | null;
    source: string;
  } | null>(null);

  const [provisioning, setProvisioning] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [syncingWebhook, setSyncingWebhook] = useState(false);
  const [provisionSteps, setProvisionSteps] = useState<ProvisionStep[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function inspectRepository(repo: RepoSummary, customJobName?: string) {
    const jobName = (customJobName ?? repo.name).trim() || repo.name;
    setInspecting(true);
    setError(null);
    setShowJenkinsfilePreview(false);

    try {
      const res = await fetch(
        `/api/github/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/inspect?jobName=${encodeURIComponent(jobName)}`
      );
      const data = await res.json();

      if (res.status === 401 && data.code) {
        setGithubNeedsAuth(true);
        setInspection(null);
        return;
      }

      if (!res.ok) {
        setError(data.error || "Unable to inspect repository.");
        return;
      }

      setInspection(data as RepoInspection);
    } catch {
      setError("Failed to inspect GitHub repository.");
    } finally {
      setInspecting(false);
    }
  }

  async function loadRepositories() {
    setError(null);
    try {
      const res = await fetch("/api/github/repos");
      const data = await res.json();

      if (res.status === 401 && data.code) {
        setGithubNeedsAuth(true);
        setRepos([]);
        return;
      }

      if (!res.ok) {
        setError(data.error || "Unable to load GitHub repositories.");
        return;
      }

      const loadedRepos = Array.isArray(data.repos) ? (data.repos as RepoSummary[]) : [];
      setGithubNeedsAuth(false);
      setGithubUsername(data.username ?? null);
      setGithubAppInfo(data.githubApp ?? null);
      setRepos(loadedRepos);

      if (loadedRepos.length > 0) {
        const current =
          loadedRepos.find((item) => item.fullName === selectedRepoFullName) ??
          loadedRepos[0];
        setSelectedRepoFullName(current.fullName);
        setProjectNameInput(current.name);
        setJobNameInput(current.linkedProject?.jenkinsJobName || current.name);
        await inspectRepository(
          current,
          current.linkedProject?.jenkinsJobName || current.name
        );
      }
    } catch {
      setError("Unable to reach GitHub repository service.");
    } finally {
      setLoadingRepos(false);
    }
  }

  async function loadTunnelInfo() {
    try {
      const res = await fetch("/api/jenkins/tunnel");
      if (!res.ok) return;
      const data = await res.json();
      setTunnelInfo(data);
    } catch {
      // Ignore transient tunnel detection errors
    }
  }

  useEffect(() => {
    if (status !== "authenticated" || !canCreateProject) return;

    async function init() {
      await Promise.all([loadRepositories(), loadTunnelInfo()]);
    }

    void init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, canCreateProject]);

  const filteredRepos = useMemo(() => {
    const query = repoSearch.trim().toLowerCase();
    return repos.filter((repo) => {
      if (repoFilter === "admin" && !repo.permissions.admin) return false;
      if (repoFilter === "private" && !repo.private) return false;
      if (repoFilter === "linked" && !repo.linkedProject) return false;
      if (!query) return true;
      return (
        repo.fullName.toLowerCase().includes(query) ||
        (repo.description || "").toLowerCase().includes(query)
      );
    });
  }, [repos, repoSearch, repoFilter]);

  const selectedRepo = useMemo(() => {
    return (
      repos.find((repo) => repo.fullName === selectedRepoFullName) ??
      filteredRepos[0] ??
      null
    );
  }, [repos, filteredRepos, selectedRepoFullName]);

  async function selectRepo(repo: RepoSummary) {
    setSelectedRepoFullName(repo.fullName);
    setProjectNameInput(repo.name);
    const defaultJob = repo.linkedProject?.jenkinsJobName || repo.name;
    setJobNameInput(defaultJob);
    setSuccess(null);
    setProvisionSteps([]);
    setOverwriteJenkinsfile(false);
    await inspectRepository(repo, defaultJob);
  }

  async function provisionPipeline(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedRepo) return;

    const projectName = projectNameInput.trim();
    const jenkinsJobName = jobNameInput.trim();
    if (!projectName || !jenkinsJobName) {
      setError("Project name and Jenkins job name are required.");
      return;
    }

    setProvisioning(true);
    setError(null);
    setSuccess(null);
    setProvisionSteps([]);

    try {
      const res = await fetch("/api/projects/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          projectName,
          jenkinsJobName,
          commitJenkinsfile,
          overwriteJenkinsfile,
          createMissingBranches,
          createJenkinsJob,
          createWebhook,
          jenkinsPublicUrl: jenkinsPublicUrl.trim(),
        }),
      });
      const data = await res.json();

      if (Array.isArray(data.steps)) {
        setProvisionSteps(data.steps);
      }

      if (res.status === 401 && data.code) {
        setGithubNeedsAuth(true);
        return;
      }

      if (!res.ok) {
        setError(data.error || "Unable to provision pipeline.");
        return;
      }

      setSuccess(
        `Provisioning completed for "${data.project?.name || projectName}" (Jenkins job: ${jenkinsJobName}).`
      );
      await loadRepositories();
    } finally {
      setProvisioning(false);
    }
  }

  async function scanJenkinsNow() {
    const jenkinsJobName = jobNameInput.trim();
    if (!jenkinsJobName) return;

    setScanning(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/jenkins/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jenkinsJobName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to trigger Jenkins branch scan.");
        return;
      }
      setSuccess(data.message || `Triggered branch scan for "${jenkinsJobName}".`);
    } finally {
      setScanning(false);
    }
  }

  async function syncRepoWebhook() {
    if (!selectedRepo) return;

    setSyncingWebhook(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/github/sync-webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          jenkinsPublicUrl: jenkinsPublicUrl.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to sync GitHub webhook.");
        return;
      }

      const first = data.results?.[0];
      if (first?.status === "failed") {
        setError(first.error || "Unable to sync GitHub webhook.");
        return;
      }

      setSuccess(
        `GitHub webhook ${first?.status === "updated" ? "updated" : first?.status === "created" ? "created" : "verified"} → ${data.webhookUrl}`
      );
      await inspectRepository(selectedRepo, jobNameInput);
    } finally {
      setSyncingWebhook(false);
    }
  }

  if (status === "loading") {
    return (
      <main className={PAGE_SHELL}>
        <div className="mx-auto max-w-7xl">
          <AppHeader />
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-500 shadow-xs dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
            Loading pipeline workspace…
          </div>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className={PAGE_SHELL}>
        <div className="mx-auto max-w-7xl">
          <AppHeader />
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
            <h1 className="text-xl font-semibold text-slate-950 dark:text-white">
              Sign in required
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Please sign in from the overview page to browse GitHub repositories.
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-slate-950"
            >
              Go to sign in
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!canCreateProject) {
    return (
      <main className={PAGE_SHELL}>
        <div className="mx-auto max-w-7xl">
          <AppHeader />
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-10 text-center dark:border-amber-500/30 dark:bg-amber-500/5">
            <h1 className="text-xl font-semibold text-slate-950 dark:text-white">
              Pipeline Creator permission required
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Your account ({session.user?.email}) does not currently have permission to inspect repositories or create Jenkins pipelines. Ask an administrator to enable <strong>Pipeline Creation</strong> for your user in the Admin Console.
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Return to overview
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className={PAGE_SHELL}>
      <div className="mx-auto max-w-7xl">
        <AppHeader />

        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-sky-700 dark:text-cyan-400">
              GitHub &amp; Jenkins Onboarding
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
              Repositories &amp; Pipeline Readiness
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Inspect your GitHub repositories, check branch and Jenkinsfile readiness, and verify Jenkins job availability.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {githubUsername && (
              <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-700 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                GitHub: @{githubUsername}
              </span>
            )}
            {githubAppInfo?.configured && githubAppInfo.installUrl && (
              <a
                href={githubAppInfo.installUrl}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
              >
                {githubAppInfo.installationCount > 0
                  ? "Manage GitHub App Repos"
                  : "+ Install GitHub App"}
              </a>
            )}
            <button
              type="button"
              disabled={loadingRepos}
              onClick={() => {
                setLoadingRepos(true);
                void loadRepositories();
              }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500"
            >
              {loadingRepos ? "Syncing…" : "Refresh Repos"}
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
            {error}
          </div>
        )}
        {success && (
          <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
            {success}
          </div>
        )}

        {githubNeedsAuth ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900/75">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-sky-700 dark:text-cyan-400">
              GitHub Connection Required
            </p>
            <h2 className="mt-2 text-xl font-semibold text-slate-950 dark:text-white">
              Sign in with GitHub to browse your repositories
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600 dark:text-slate-400">
              You are currently signed in without an active GitHub OAuth token (for example, via Microsoft). Sign in with GitHub using your invited verified email to list repositories and inspect branches, Jenkinsfiles, and webhooks.
            </p>
            <button
              type="button"
              onClick={() => signIn("github", { callbackUrl: "/pipelines" })}
              className="mt-6 inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100"
            >
              Continue with GitHub
            </button>
          </div>
        ) : (
          <section className="grid gap-6 lg:grid-cols-[360px_1fr]">
            {/* Left Sidebar: GitHub Repo List */}
            <aside className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/75">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                  Your Repositories
                </h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {repos.length}
                </span>
              </div>

              <input
                type="search"
                value={repoSearch}
                onChange={(event) => setRepoSearch(event.target.value)}
                placeholder="Search owner/repo…"
                className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500 dark:border-slate-800 dark:bg-slate-950/90 dark:text-slate-200 dark:placeholder:text-slate-500 dark:focus:border-cyan-400"
              />

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "admin", label: "Admin" },
                    { id: "private", label: "Private" },
                    { id: "linked", label: "Linked" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRepoFilter(item.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      repoFilter === item.id
                        ? "bg-slate-900 text-white dark:bg-slate-800 dark:text-white"
                        : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="mt-3 max-h-[580px] space-y-2 overflow-y-auto pr-1">
                {loadingRepos ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    Loading GitHub repositories…
                  </div>
                ) : filteredRepos.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                    No repositories match your filter.
                  </div>
                ) : (
                  filteredRepos.map((repo) => {
                    const isSelected = selectedRepo?.fullName === repo.fullName;
                    return (
                      <button
                        key={repo.id}
                        type="button"
                        onClick={() => void selectRepo(repo)}
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          isSelected
                            ? "border-sky-400 bg-sky-50/90 shadow-xs dark:border-cyan-400/60 dark:bg-cyan-500/10"
                            : "border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-100/70 dark:border-slate-800/80 dark:bg-slate-950/50 dark:hover:border-slate-700 dark:hover:bg-slate-900/80"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-white">
                            {repo.fullName}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              repo.private
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                                : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            {repo.private ? "Private" : "Public"}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                            {repo.defaultBranch}
                          </span>
                          {repo.connectionMode === "github_app" && (
                            <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                              GitHub App
                            </span>
                          )}
                          {repo.permissions.admin ? (
                            <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                              Admin
                            </span>
                          ) : repo.permissions.push ? (
                            <span className="rounded-md bg-sky-100 px-1.5 py-0.5 font-semibold text-sky-800 dark:bg-cyan-500/15 dark:text-cyan-300">
                              Push
                            </span>
                          ) : (
                            <span className="rounded-md bg-slate-200 px-1.5 py-0.5 font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                              Read only
                            </span>
                          )}
                          {repo.linkedProject && (
                            <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 font-semibold text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300">
                              Linked: {repo.linkedProject.name}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Right Panel: Repository & Jenkins Inspection */}
            <div className="space-y-5">
              {!selectedRepo ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-12 text-center dark:border-slate-800 dark:bg-slate-900/50">
                  <p className="text-base font-semibold text-slate-900 dark:text-slate-200">
                    Select a repository
                  </p>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Pick a GitHub repository from the left to inspect its branches, Jenkinsfile, webhooks, and Jenkins status.
                  </p>
                </div>
              ) : (
                <>
                  {/* Selected Repo Header + Job Name Check */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800/90 dark:bg-slate-900/75">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="font-mono text-xl font-semibold text-slate-950 dark:text-white">
                            {selectedRepo.fullName}
                          </h2>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              selectedRepo.private
                                ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                                : "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            {selectedRepo.private ? "Private Repo" : "Public Repo"}
                          </span>
                        </div>
                        {selectedRepo.description && (
                          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                            {selectedRepo.description}
                          </p>
                        )}
                      </div>

                      <a
                        href={selectedRepo.htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-slate-500"
                      >
                        Open on GitHub ↗
                      </a>
                    </div>

                    <div className="mt-5 grid gap-3 border-t border-slate-200 pt-5 sm:grid-cols-[1fr_1fr_auto] dark:border-slate-800/80">
                      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Portal Project Name
                        <input
                          value={projectNameInput}
                          onChange={(event) => setProjectNameInput(event.target.value)}
                          className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400"
                        />
                      </label>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Jenkins Job Name (PORTAL_JOB_NAME)
                        <input
                          value={jobNameInput}
                          onChange={(event) => setJobNameInput(event.target.value)}
                          className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-normal text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400"
                        />
                      </label>
                      <div className="flex items-end">
                        <button
                          type="button"
                          disabled={inspecting}
                          onClick={() =>
                            void inspectRepository(selectedRepo, jobNameInput)
                          }
                          className="w-full rounded-xl border border-slate-300 bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-200 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                        >
                          {inspecting ? "Inspecting…" : "Check Readiness"}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Readiness Cards */}
                  {inspecting ? (
                    <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 shadow-xs dark:border-slate-800 dark:bg-slate-900/75 dark:text-slate-400">
                      Inspecting GitHub branches, Jenkinsfile, webhooks, and Jenkins server…
                    </div>
                  ) : inspection ? (
                    <div className="grid gap-4 md:grid-cols-2">
                      {/* 1. Permissions */}
                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/75">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          1. GitHub Access
                        </p>
                        <div className="mt-3 space-y-2 text-sm">
                          {inspection.githubApp?.configured && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-700 dark:text-slate-300">
                                GitHub App Installation
                              </span>
                              {inspection.githubApp.installed ? (
                                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                                  Connected
                                </span>
                              ) : inspection.githubApp.installUrl ? (
                                <a
                                  href={inspection.githubApp.installUrl}
                                  className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 underline underline-offset-2 hover:bg-amber-200 dark:bg-amber-500/15 dark:text-amber-300"
                                >
                                  Install on repo →
                                </a>
                              ) : (
                                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                                  Not installed
                                </span>
                              )}
                            </div>
                          )}
                          <div className="flex items-center justify-between">
                            <span className="text-slate-700 dark:text-slate-300">
                              Commit Jenkinsfile (Push)
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                inspection.repo.permissions.push
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300"
                              }`}
                            >
                              {inspection.repo.permissions.push ? "Allowed" : "Missing"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-700 dark:text-slate-300">
                              Create Webhooks (Admin)
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                inspection.repo.permissions.admin
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                              }`}
                            >
                              {inspection.repo.permissions.admin
                                ? "Allowed"
                                : "No admin role"}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* 2. Promotion Branches */}
                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/75">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            2. Promotion Branches
                          </p>
                          <span className="text-xs text-slate-500">
                            {inspection.branches.length} total branches
                          </span>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {inspection.branchStatus.map((branch) => (
                            <span
                              key={branch.name}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold ${
                                branch.exists
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                                  : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                              }`}
                            >
                              <span>{branch.name}</span>
                              <span>{branch.exists ? "✓" : "Missing"}</span>
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* 3. Jenkinsfile Check */}
                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/75">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            3. Jenkinsfile ({inspection.repo.defaultBranch})
                          </p>
                          {inspection.jenkinsfile.exists && (
                            <button
                              type="button"
                              onClick={() =>
                                setShowJenkinsfilePreview((prev) => !prev)
                              }
                              className="text-xs font-semibold text-sky-700 underline underline-offset-4 dark:text-cyan-300"
                            >
                              {showJenkinsfilePreview ? "Hide preview" : "Preview"}
                            </button>
                          )}
                        </div>
                        <div className="mt-3 space-y-2 text-sm">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-700 dark:text-slate-300">
                              Jenkinsfile present
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                inspection.jenkinsfile.exists
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                              }`}
                            >
                              {inspection.jenkinsfile.exists ? "Found" : "Missing"}
                            </span>
                          </div>
                          {inspection.jenkinsfile.exists && (
                            <div className="flex items-center justify-between">
                              <span className="text-slate-700 dark:text-slate-300">
                                Portal-aware config
                              </span>
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                  inspection.jenkinsfile.portalAware
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                                    : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                                }`}
                              >
                                {inspection.jenkinsfile.portalAware
                                  ? `Ready (${inspection.jenkinsfile.portalJobName})`
                                  : "Needs portal template"}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* 4. Jenkins & Portal Registration */}
                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/75">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          4. Jenkins &amp; Portal Status
                        </p>
                        <div className="mt-3 space-y-2 text-sm">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-700 dark:text-slate-300">
                              Jenkins job ({inspection.requestedJobName})
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                !inspection.jenkins.reachable
                                  ? "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300"
                                  : inspection.jenkins.exists
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                                    : "bg-sky-100 text-sky-800 dark:bg-cyan-500/15 dark:text-cyan-300"
                              }`}
                            >
                              {!inspection.jenkins.reachable
                                ? "Jenkins unreachable"
                                : inspection.jenkins.exists
                                  ? "Exists on Jenkins"
                                  : "Available to create"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-700 dark:text-slate-300">
                              GitHub Jenkins Webhook
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                inspection.githubApp?.installed
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : !inspection.hooksAccessible
                                    ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                    : inspection.webhooks.some((w) => w.isJenkinsWebhook)
                                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                                      : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                              }`}
                            >
                              {inspection.githubApp?.installed
                                ? "Managed by GitHub App"
                                : !inspection.hooksAccessible
                                  ? "Admin needed"
                                  : inspection.webhooks.some((w) => w.isJenkinsWebhook)
                                    ? "Configured"
                                    : "Not configured"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-700 dark:text-slate-300">
                              Portal project record
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                inspection.portal.linkedProject
                                  ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300"
                                  : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              }`}
                            >
                              {inspection.portal.linkedProject
                                ? `Linked (${inspection.portal.linkedProject.name})`
                                : "Not registered yet"}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {showJenkinsfilePreview && inspection?.jenkinsfile.preview && (
                    <div className="rounded-2xl border border-slate-200 bg-slate-950 p-4 text-xs text-slate-200 dark:border-slate-800">
                      <p className="mb-2 font-mono text-[11px] uppercase tracking-wider text-cyan-400">
                        Jenkinsfile Preview ({inspection.repo.defaultBranch})
                      </p>
                      <pre className="max-h-72 overflow-auto font-mono leading-5">
                        {inspection.jenkinsfile.preview}
                      </pre>
                    </div>
                  )}

                  {/* Provisioning & Actions Card */}
                  {inspection && (
                    <form
                      onSubmit={(event) => void provisionPipeline(event)}
                      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800/90 dark:bg-slate-900/75"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wider text-sky-700 dark:text-cyan-400">
                            Automated Pipeline Provisioning
                          </p>
                          <h3 className="mt-1 text-base font-semibold text-slate-950 dark:text-white">
                            {inspection.portal.linkedProject
                              ? `Update or re-sync "${inspection.portal.linkedProject.name}"`
                              : "Set up Jenkins Multibranch Pipeline & Webhook"}
                          </h3>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            Configure everything directly from the portal—no manual Jenkins job setup needed.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {inspection.repo.permissions.admin && (
                            <button
                              type="button"
                              disabled={syncingWebhook}
                              onClick={() => void syncRepoWebhook()}
                              className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              {syncingWebhook ? "Syncing…" : "Sync Webhook"}
                            </button>
                          )}
                          {inspection.jenkins.exists && (
                            <button
                              type="button"
                              disabled={scanning}
                              onClick={() => void scanJenkinsNow()}
                              className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              {scanning ? "Scanning…" : "Scan Jenkins Branches"}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70">
                          <input
                            type="checkbox"
                            checked={commitJenkinsfile}
                            onChange={(e) => setCommitJenkinsfile(e.target.checked)}
                            className="mt-0.5 h-4 w-4 accent-sky-600 dark:accent-cyan-400"
                          />
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              Commit portal Jenkinsfile
                            </p>
                            <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                              Sets PORTAL_JOB_NAME={jobNameInput || selectedRepo.name} on {inspection.repo.defaultBranch}.
                            </p>
                          </div>
                        </label>

                        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70">
                          <input
                            type="checkbox"
                            checked={createMissingBranches}
                            onChange={(e) => setCreateMissingBranches(e.target.checked)}
                            className="mt-0.5 h-4 w-4 accent-sky-600 dark:accent-cyan-400"
                          />
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              Create missing promotion branches
                            </p>
                            <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                              Ensures develop, preprod, and uat branches exist.
                            </p>
                          </div>
                        </label>

                        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70">
                          <input
                            type="checkbox"
                            checked={createJenkinsJob}
                            onChange={(e) => setCreateJenkinsJob(e.target.checked)}
                            className="mt-0.5 h-4 w-4 accent-sky-600 dark:accent-cyan-400"
                          />
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              Create Jenkins Multibranch job
                            </p>
                            <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                              Creates WorkflowMultiBranchProject and triggers initial scan.
                            </p>
                          </div>
                        </label>

                        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70">
                          <input
                            type="checkbox"
                            checked={createWebhook}
                            onChange={(e) => setCreateWebhook(e.target.checked)}
                            className="mt-0.5 h-4 w-4 accent-sky-600 dark:accent-cyan-400"
                          />
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              Register GitHub push webhook
                            </p>
                            <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                              Automatically registers push webhook using active Jenkins tunnel.
                            </p>
                          </div>
                        </label>
                      </div>

                      {inspection.branches.length === 0 && (
                        <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-200">
                          Empty repository (0 commits): keeping <strong>Commit portal Jenkinsfile</strong> checked will initialize <strong>{inspection.repo.defaultBranch}</strong> automatically and branch <strong>develop</strong>, <strong>preprod</strong>, and <strong>uat</strong> from it.
                        </div>
                      )}

                      {commitJenkinsfile && inspection.jenkinsfile.exists && (
                        <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                          <input
                            type="checkbox"
                            checked={overwriteJenkinsfile}
                            onChange={(e) => setOverwriteJenkinsfile(e.target.checked)}
                            className="h-4 w-4 accent-amber-600"
                          />
                          <span>
                            A Jenkinsfile already exists on <strong>{inspection.repo.defaultBranch}</strong>. Check this to overwrite it with the generated portal Jenkinsfile.
                          </span>
                        </label>
                      )}

                      {createWebhook && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/70">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800 dark:text-slate-200">
                                {tunnelInfo?.webhookEndpoint
                                  ? `Webhook URL auto-detected (${tunnelInfo.source})`
                                  : "No active Jenkins tunnel detected"}
                              </p>
                              <p className="mt-0.5 truncate font-mono text-[11px] text-slate-600 dark:text-slate-400">
                                {tunnelInfo?.webhookEndpoint ||
                                  "Start ngrok http 8080 or set JENKINS_PUBLIC_URL in .env, or enter a custom URL."}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void loadTunnelInfo()}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              >
                                Re-detect
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowCustomUrl((prev) => !prev)}
                                className="text-[11px] font-semibold text-sky-700 underline underline-offset-4 dark:text-cyan-300"
                              >
                                {showCustomUrl ? "Hide override" : "Override URL"}
                              </button>
                            </div>
                          </div>

                          {showCustomUrl && (
                            <input
                              type="url"
                              value={jenkinsPublicUrl}
                              onChange={(e) => setJenkinsPublicUrl(e.target.value)}
                              placeholder="https://custom-jenkins.example.com"
                              className="mt-2.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-cyan-400"
                            />
                          )}
                        </div>
                      )}

                      {inspection.githubApp?.configured && !inspection.githubApp.installed && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                          GitHub App is not installed on <strong>{selectedRepo.fullName}</strong> yet. Use{" "}
                          {inspection.githubApp.installUrl ? (
                            <a
                              href={inspection.githubApp.installUrl}
                              className="font-semibold underline underline-offset-4"
                            >
                              Install / Manage GitHub App Repos
                            </a>
                          ) : (
                            <strong>Manage GitHub App Repos</strong>
                          )}{" "}
                          to grant access to this repository first; otherwise provisioning writes or webhook setup may return 403.
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800/80">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="submit"
                            disabled={
                              provisioning || Boolean(inspection.portal.jobNameInUse && inspection.portal.jobNameInUse._id !== inspection.portal.linkedProject?._id)
                            }
                            className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
                          >
                            {provisioning
                              ? "Provisioning…"
                              : inspection.portal.linkedProject
                                ? "Run Provisioning / Sync"
                                : "Provision Pipeline & Register Project"}
                          </button>

                          {session.user?.isAdmin && (
                            <Link
                              href="/admin"
                              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              Open Admin Console →
                            </Link>
                          )}
                        </div>
                      </div>

                      {provisionSteps.length > 0 && (
                        <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800/80">
                          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Provisioning Summary
                          </p>
                          <div className="space-y-2">
                            {provisionSteps.map((step) => (
                              <div
                                key={step.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/70"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 dark:text-white">
                                    {step.label}
                                  </p>
                                  <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                                    {step.detail}
                                  </p>
                                </div>
                                <span
                                  className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                                    STEP_BADGE[step.status]
                                  }`}
                                >
                                  {step.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </form>
                  )}
                </>
              )}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
