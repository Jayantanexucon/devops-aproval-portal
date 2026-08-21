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