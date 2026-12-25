import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { checkProductionEnv } from "./check-production-env.mjs";

function runNpm(script, env) {
  // Vercel runs on Linux; cmd.exe is needed for npm.cmd on Windows.
  const result = spawnSync(
    process.platform === "win32" ? "cmd.exe" : "npm",
    process.platform === "win32" ? ["/d", "/s", "/c", `npm run ${script}`] : ["run", script],
    { env, stdio: "inherit" }
  );
  if (result.error || result.status !== 0) throw new Error(`npm run ${script} failed`);
}

export function buildVercel(env = process.env, run = runNpm) {
  if (env.VERCEL_ENV === "production") {
    checkProductionEnv(env);
    run("db:deploy", { ...env, DATABASE_URL: env.PRODUCTION_DATABASE_URL });
  }
  run("build", env);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildVercel();
}
