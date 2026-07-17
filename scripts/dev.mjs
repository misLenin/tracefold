import { spawn } from "node:child_process";
import { resolve } from "node:path";

const root = process.cwd();
const children = [
  spawn(process.execPath, [resolve(root, "scripts", "dev-web.mjs")], {
    cwd: root,
    env: process.env,
    stdio: "inherit",
  }),
  spawn(process.execPath, [
    "--experimental-strip-types",
    "--experimental-specifier-resolution=node",
    resolve(root, "scripts", "companion-server.mjs"),
  ], {
    cwd: root,
    env: process.env,
    stdio: "inherit",
  }),
];

let stopping = false;

function stop(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
  const timer = setTimeout(() => {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
  }, 2_000);
  timer.unref();
  Promise.all(children.map((child) => new Promise((resolveExit) => {
    if (child.exitCode !== null || child.signalCode !== null) resolveExit();
    else child.once("exit", resolveExit);
  }))).finally(() => process.exit(exitCode));
}

for (const child of children) {
  child.once("error", () => stop(1));
  child.once("exit", (code, signal) => {
    if (!stopping) stop(code ?? (signal ? 1 : 0));
  });
}

process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
