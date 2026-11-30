// Phase 5's gate (#312): a self-hosted install that runs air-gapped, with
// single sign-on and audit logs on and no license key.
//
// It starts gate/compose.yml: the server's image, PostgreSQL, Valkey and
// Keycloak on a Docker network with no route out. It proves the server
// cannot reach the internet, then runs the driver on the same closed
// network with the setup code from the server's log. The driver sets the
// server up, signs Grace in through Keycloak and finds the sign-in in the
// audit log (gate/drive.mjs). Then it removes the project and its volumes.
//
//   node deploy/docker/gate.mjs            # the image NETHER_VERSION names, pulled or built
//   node deploy/docker/gate.mjs --build    # built from this checkout first
//
// CI runs it on the image it built, after deploy/docker/check.mjs.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("gate/compose.yml", import.meta.url));
const project = "nether-gate";
const env = {
  ...process.env,
  // Fresh for each run, and never written down.
  NETHER_GATE_SECRET_KEY: randomBytes(32).toString("base64"),
};

function compose(args, { allowFailure = false, show = false } = {}) {
  const result = spawnSync("docker", ["compose", "-p", project, "-f", file, ...args], {
    env,
    encoding: "utf8",
    stdio: ["ignore", show ? "inherit" : "pipe", show ? "inherit" : "pipe"],
  });
  if (result.status !== 0 && !allowFailure) {
    throw new Error(`docker compose ${args.join(" ")} failed:\n${result.stderr ?? ""}`);
  }
  return result;
}

function check(condition, what) {
  if (!condition) throw new Error(`Failed: ${what}`);
  console.log(`ok - ${what}`);
}

try {
  if (process.argv.includes("--build")) {
    const root = fileURLToPath(new URL("../..", import.meta.url));
    const built = spawnSync(
      "docker",
      [
        "build",
        "-f",
        "deploy/docker/Dockerfile",
        "-t",
        `ghcr.io/fzn0x/nether-server:${env.NETHER_VERSION ?? "latest"}`,
        ".",
      ],
      { cwd: root, stdio: "inherit" },
    );
    if (built.status !== 0) throw new Error("docker build failed");
  }
  compose(["up", "-d", "server", "postgres", "valkey", "keycloak"]);

  // The server's setup code, from its log, as an admin would read it.
  let setupCode;
  const deadline = Date.now() + 180_000;
  while (setupCode === undefined && Date.now() < deadline) {
    const logs = compose(["logs", "--no-color", "server"]).stdout;
    setupCode = /Set it up from the app with this code: ([A-Z0-9-]+)/.exec(logs)?.[1];
    if (setupCode === undefined) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  check(
    setupCode !== undefined,
    "the server started on the closed network and logged its setup code",
  );

  // No route out: the server cannot reach the internet, by name or by address.
  const outside = compose(
    [
      "exec",
      "-T",
      "server",
      "node",
      "-e",
      `Promise.allSettled([
        fetch("https://github.com", { signal: AbortSignal.timeout(10000) }),
        fetch("http://1.1.1.1", { signal: AbortSignal.timeout(10000) }),
      ]).then((tries) => process.exit(tries.some((one) => one.status === "fulfilled") ? 1 : 0))`,
    ],
    { allowFailure: true },
  );
  check(outside.status === 0, "the server cannot reach the internet, by name or by address");

  const drive = compose(
    ["--profile", "drive", "run", "--rm", "-e", `NETHER_GATE_SETUP_CODE=${setupCode}`, "driver"],
    {
      allowFailure: true,
      show: true,
    },
  );
  check(drive.status === 0, "the driver signed in through Keycloak and found it in the audit log");
  console.log(
    "Phase 5's gate holds: air-gapped, single sign-on and audit logs on, no license key.",
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  console.error(compose(["logs", "--no-color", "--tail", "80"], { allowFailure: true }).stdout);
  process.exitCode = 1;
} finally {
  compose(["--profile", "drive", "down", "--volumes", "--remove-orphans"], { allowFailure: true });
}
