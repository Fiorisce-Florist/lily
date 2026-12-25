import assert from "node:assert/strict";
import { test } from "node:test";
import { deployVercel } from "./deploy-vercel.mjs";

const env = {
  GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "push", GH_TOKEN: "github-secret",
  GITHUB_REPOSITORY: "owner/repo", GITHUB_REPOSITORY_ID: "123", GITHUB_SHA: "verified-sha",
  VERCEL_TOKEN: "vercel-secret", VERCEL_ORG_ID: "team", VERCEL_PROJECT_ID: "project",
};
function mock({ stale = false, state = "READY", sha = env.GITHUB_SHA, status = 200, wrongRepo = false, aliasAssigned = true } = {}) {
  const calls = [];
  return {
    calls,
    fetcher: async (url, options) => {
      calls.push({ url, ...options });
      let data;
      if (url.startsWith("https://api.github.com/")) data = { sha: stale ? "new-sha" : env.GITHUB_SHA };
      else if (url.includes("/projects/")) data = { name: "existing-project", link: { type: "github", repoId: wrongRepo ? "456" : "123" } };
      else if (options.method === "POST") data = { id: "dpl_test" };
      else data = { readyState: state, aliasAssigned, gitSource: { sha } };
      return { ok: status === 200, status, json: async () => data };
    },
  };
}
test("deploys the verified SHA using existing Vercel settings and waits for promotion", async () => {
  const { calls, fetcher } = mock();
  assert.deepEqual(await deployVercel(env, fetcher), { id: "dpl_test", sha: env.GITHUB_SHA });
  const post = calls.find((call) => call.method === "POST");
  assert.deepEqual(JSON.parse(post.body), {
    name: "existing-project", project: "project", target: "production",
    gitSource: { type: "github", repoId: "123", ref: "main", sha: env.GITHUB_SHA },
  });
  assert.ok(!calls.some((call) => call.url.includes("/env")));
});
test("stale main commits and pull requests cannot create deployments", async () => {
  const { calls, fetcher } = mock({ stale: true });
  assert.deepEqual(await deployVercel(env, fetcher), { skipped: true });
  await assert.rejects(deployVercel({ ...env, GITHUB_EVENT_NAME: "pull_request" }, fetcher), /requires a main/);
  assert.ok(!calls.some((call) => call.method === "POST"));
});
test("refuses a project linked to another repository", async () => {
  const { calls, fetcher } = mock({ wrongRepo: true });
  await assert.rejects(deployVercel(env, fetcher), /connected to this/);
  assert.ok(!calls.some((call) => call.method === "POST"));
});
test("deployment failure, wrong SHA and API failure fail the job", async () => {
  for (const state of ["ERROR", "CANCELED", "BLOCKED"]) {
    await assert.rejects(deployVercel(env, mock({ state }).fetcher), /failed/);
  }
  await assert.rejects(deployVercel(env, mock({ sha: "other" }).fetcher), /does not match/);
  await assert.rejects(deployVercel(env, mock({ status: 403 }).fetcher), /HTTP 403/);
});
test("an unpromoted build times out without reporting production success", async () => {
  await assert.rejects(deployVercel(env, mock({ aliasAssigned: false }).fetcher, async () => {}), /Timed out/);
});
