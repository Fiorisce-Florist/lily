import { pathToFileURL } from "node:url";

export async function deployVercel(env = process.env, fetcher = fetch, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
  if (env.GITHUB_REF !== "refs/heads/main" || !["push", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME)) {
    throw new Error("Production deployment requires a main push or manual workflow run.");
  }
  for (const key of ["GH_TOKEN", "GITHUB_REPOSITORY", "GITHUB_REPOSITORY_ID", "GITHUB_SHA", "VERCEL_TOKEN", "VERCEL_ORG_ID", "VERCEL_PROJECT_ID"]) {
    if (!env[key]?.trim()) throw new Error(`Missing deployment variable: ${key}`);
  }
  async function request(url, token, body) {
    const response = await fetcher(url, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
      redirect: "error",
    });
    // Do not print API response bodies: they may contain configuration values.
    if (!response.ok) throw new Error(`Deployment API request failed (HTTP ${response.status}).`);
    return response.json();
  }
  const github = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/commits/main`;
  async function isCurrent() {
    return (await request(github, env.GH_TOKEN)).sha === env.GITHUB_SHA;
  }
  if (!await isCurrent()) return { skipped: true };
  const team = `teamId=${encodeURIComponent(env.VERCEL_ORG_ID)}`;
  const api = (path) => `https://api.vercel.com${path}?${team}`;
  const project = await request(api(`/v9/projects/${encodeURIComponent(env.VERCEL_PROJECT_ID)}`), env.VERCEL_TOKEN);
  if (project.link?.type !== "github" || String(project.link.repoId) !== env.GITHUB_REPOSITORY_ID) {
    throw new Error("Vercel project must be connected to this GitHub repository.");
  }
  if (!await isCurrent()) return { skipped: true };
  const created = await request(api("/v13/deployments"), env.VERCEL_TOKEN, {
    name: project.name,
    project: env.VERCEL_PROJECT_ID,
    target: "production",
    gitSource: { type: "github", repoId: env.GITHUB_REPOSITORY_ID, ref: "main", sha: env.GITHUB_SHA },
  });
  if (!created.id) throw new Error("Vercel did not return a deployment ID.");
  for (let attempt = 0; attempt < 60; attempt++) {
    const deployment = await request(api(`/v13/deployments/${encodeURIComponent(created.id)}`), env.VERCEL_TOKEN);
    if (["ERROR", "CANCELED", "BLOCKED"].includes(deployment.readyState) || deployment.aliasError) {
      throw new Error(`Vercel deployment ${created.id} failed. See Vercel logs.`);
    }
    if (deployment.readyState === "READY" && (deployment.aliasAssigned === true || deployment.readySubstate === "PROMOTED")) {
      if (deployment.gitSource?.sha !== env.GITHUB_SHA && deployment.meta?.githubCommitSha !== env.GITHUB_SHA) {
        throw new Error("Deployed commit does not match the verified SHA.");
      }
      return { id: created.id, sha: env.GITHUB_SHA };
    }
    await sleep(30_000);
  }
  throw new Error(`Timed out waiting for ${created.id}. Check Vercel before retrying; the remote deployment may still be running.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await deployVercel();
    console.log(result.skipped ? "Skipped: main has a newer commit." : `Production deployment ready: ${result.id} (${result.sha})`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
