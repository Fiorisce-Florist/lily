import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
for (const route of ["upload-url", "finalize"]) {
  const tracePath = path.join(root, ".next/server/app/api/admin/media", route, "route.js.nft.json");
  const trace = JSON.parse(await readFile(tracePath, "utf8"));
  const files = trace.files.map((file) => path.resolve(path.dirname(tracePath), file));
  if (process.platform === "linux" && process.arch === "x64") {
    assert.ok(files.some((file) => /@img\/sharp-linux-x64\/lib\/.*\.node$/.test(file)), `${route}: missing Sharp binding`);
    assert.ok(files.some((file) => /@img\/sharp-libvips-linux-x64\/lib\/libvips-cpp\.so\./.test(file)), `${route}: missing libvips`);
  }
  // Outside the workspace: the smoke test must not resolve missing dependencies from the checkout.
  const isolated = await mkdtemp(path.join(tmpdir(), "lily-sharp-trace-"));
  try {
    for (const file of files) {
      const relative = path.relative(root, file);
      assert.ok(!relative.startsWith("..") && !path.isAbsolute(relative), "Trace escaped project root");
      if (!relative.startsWith(`node_modules${path.sep}`) || !(await stat(file)).isFile()) continue;
      const destination = path.join(isolated, relative);
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(file, destination);
    }
    const result = spawnSync(process.execPath, ["-e", `
      const assert = require('node:assert/strict');
      if (process.platform === 'linux' && process.arch === 'x64') {
        const fs = require('node:fs');
        const path = require('node:path');
        const directory = './node_modules/@img/sharp-linux-x64/lib';
        const binding = fs.readdirSync(directory).find(file => file.endsWith('.node'));
        assert.ok(binding, 'Missing native Sharp binding');
        require(path.resolve(directory, binding));
      }
      const sharp = require('./node_modules/sharp');
      (async () => {
        const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).png().toBuffer();
        const decoded = sharp(bytes);
        const metadata = await decoded.metadata();
        await decoded.stats();
        assert.equal(metadata.format, 'png');
        assert.equal(metadata.width, 2);
        console.log('Sharp/libvips decode passed');
      })().catch(error => { console.error(error); process.exitCode = 1; });
    `], {
      cwd: isolated,
      env: { ...process.env, NODE_PATH: "", NODE_OPTIONS: "" },
      encoding: "utf8",
      timeout: 30_000,
    });
    assert.equal(result.status, 0, `${route}: isolated Sharp failed\n${result.error ?? ""}\n${result.stderr}`);
    console.log(`${route}: ${result.stdout.trim()}`);
  } finally {
    // mkdtemp created this exact directory under the OS temp directory.
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(isolated));
    assert.ok(relative.startsWith("lily-sharp-trace-") && !relative.includes(path.sep), "Unexpected cleanup directory");
    await rm(isolated, { recursive: true, force: true });
  }
}
