import { execFileSync } from "node:child_process";
import {
  copyFile,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

const root = fileURLToPath(new URL("..", import.meta.url));
const sdk = join(root, "packages/leadmagic");
const [manager = "npm", runtime = "node", artifact] = process.argv.slice(2);
const installs = {
  npm: ["install", "--ignore-scripts", "--no-audit", "--no-fund"],
  pnpm: ["install", "--ignore-scripts", "--no-frozen-lockfile"],
  yarn: ["install", "--ignore-scripts", "--non-interactive"],
  bun: ["install", "--ignore-scripts"],
};
if (
  !(
    Object.hasOwn(installs, manager) &&
    ["node", "bun", "deno", "workerd"].includes(runtime)
  )
) {
  throw new Error(
    "Usage: test-package.mjs <npm|pnpm|yarn|bun> <node|bun|deno|workerd> [tarball]"
  );
}

const workspace = await mkdtemp(join(tmpdir(), "leadmagic-consumer-"));
const run = (program, args, cwd = workspace) =>
  execFileSync(program, args, { cwd, stdio: "inherit" });

try {
  if (artifact) {
    await copyFile(resolve(artifact), join(workspace, "leadmagic.tgz"));
  } else {
    run("pnpm", ["pack", "--pack-destination", workspace], sdk);
  }
  const tarball = (await readdir(workspace)).find((file) =>
    file.endsWith(".tgz")
  );
  await writeFile(
    join(workspace, "package.json"),
    JSON.stringify({
      private: true,
      type: "module",
      dependencies: { "@leadmagic/sdk": `file:./${tarball}` },
    })
  );
  run(manager, installs[manager]);
  const installedPackage = JSON.parse(
    await readFile(
      join(workspace, "node_modules/@leadmagic/sdk/package.json"),
      "utf8"
    )
  );
  if (installedPackage.name !== "@leadmagic/sdk") {
    throw new Error("The release tarball must be named @leadmagic/sdk.");
  }
  const license = await readFile(join(root, "LICENSE"), "utf8");
  if (
    (await readFile(
      join(workspace, "node_modules/@leadmagic/sdk/LICENSE"),
      "utf8"
    )) !== license
  ) {
    throw new Error("The packed SDK must carry the repository MIT license.");
  }
  if (manager === "npm" && runtime === "node") {
    const skillPath = "skills/leadmagic-sdk/SKILL.md";
    const installedSkill = await readFile(
      join(workspace, "node_modules/@leadmagic/sdk/dist", skillPath),
      "utf8"
    );
    if (installedSkill !== (await readFile(join(root, skillPath), "utf8"))) {
      throw new Error(
        "The installed integration skill differs from its source."
      );
    }
    await copyFile(
      new URL("./fixtures/consumer.ts", import.meta.url),
      join(workspace, "consumer.ts")
    );
    const compiler = join(sdk, "node_modules/typescript/bin/tsc");
    const flags = [
      "--strict",
      "--noEmit",
      "--target",
      "ES2022",
      "--lib",
      "ES2022,DOM,DOM.Iterable",
      "consumer.ts",
    ];
    run(process.execPath, [compiler, "--module", "NodeNext", ...flags]);
    run(process.execPath, [
      compiler,
      "--module",
      "ESNext",
      "--moduleResolution",
      "Bundler",
      ...flags,
    ]);
  }
  await copyFile(
    new URL("./fixtures/runtime.mjs", import.meta.url),
    join(workspace, "runtime.mjs")
  );
  const imports = 'import { checkRuntime } from "./runtime.mjs";\n';
  if (runtime === "workerd") {
    const bundle = await build({
      stdin: {
        contents: `${imports} export default { async fetch() { await checkRuntime(); return new Response("ok"); } };`,
        resolveDir: workspace,
      },
      format: "esm",
      bundle: true,
      write: false,
      platform: "browser",
    });
    const worker = new Miniflare({
      modules: true,
      script: bundle.outputFiles[0].text,
      compatibilityDate: "2025-12-01",
    });
    try {
      const reply = await worker.dispatchFetch("https://consumer.example/");
      if ((await reply.text()) !== "ok") {
        throw new Error("Worker smoke failed");
      }
    } finally {
      await worker.dispose();
    }
  } else {
    await writeFile(
      join(workspace, "run.mjs"),
      `${imports}await checkRuntime();\n`
    );
    const args =
      runtime === "deno"
        ? ["run", "--no-config", "--node-modules-dir=manual", "run.mjs"]
        : ["run.mjs"];
    run(runtime, args);
    if (runtime === "node") {
      run("node", [
        "--input-type=commonjs",
        "-e",
        'import("./runtime.mjs").then(m => m.checkRuntime())',
      ]);
    }
  }
  console.log(`Verified the packed SDK with ${manager} and ${runtime}.`);
} finally {
  await rm(workspace, { recursive: true, force: true });
}
