// Run from the repository root with Node.js. No extra packages required.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = import.meta.dirname;
const windows = process.platform === "win32";
const db = "docker compose up -d --wait db";
const migrate = "uv run alembic upgrade head";
const api = "uv run uvicorn app.main:app --reload";
const web = "npm run dev";
const seed = name => "uv run python -m app." + name;
const codes = seed("codes.seed");
const products = seed("products.seed");
const aliases = seed("products.aliases");
const analyze = seed("products.read_ingredients");
const prepare = ["uv sync --locked", "local-db", db, migrate, codes, aliases, products];
const checkBE = ["uv sync --locked", "uv run ruff check .", "local-db", db, migrate,
  "uv run alembic check", "uv run pytest"];
const checkFE = ["npm ci", "npm run lint", "npm test", "npm run build"];

const tasks = new Map([
  ["setup", ["최초 설치 및 로컬 기본 데이터", "env", "npm ci", ...prepare, seed("auth.seed")]],
  ["sync", ["dev 반영 후 의존성·DB·신규 상품 갱신", "sync-fe", ...prepare]],
  ["dev", ["DB와 두 개발 서버 실행", "local-db", db, "servers"]],
  ["be", ["DB와 API 실행", "local-db", db, api]],
  ["fe", ["화면 실행", web]],
  ["stop", ["로컬 DB 중지", "docker compose stop db"]],
  ["demo", ["데모 판매자 및 상품 연결", "local-db", db, codes, products,
    seed("seller.seed"), seed("seller.link_demo_products")]],
  ["ingredients", ["원료 사전 갱신 및 전체 재분석", "local-db", db, codes, aliases, analyze]],
  ["examples", ["예시 원료 추가 및 전체 재분석", "local-db", db, codes, products,
    seed("products.seed_example_ingredients"), aliases, analyze]],
  ["check", ["백엔드와 프론트 전체 검사", ...checkBE, ...checkFE]],
  ["check-be", ["백엔드 검사", ...checkBE]],
  ["check-fe", ["프론트 검사", ...checkFE]],
]);

// Use the same resolved settings as FastAPI, including shell overrides.
const guard = `import os
from ipaddress import ip_address
from app.core.config import settings
from sqlalchemy.engine import make_url
url = make_url(settings.database_url.get_secret_value())
if (settings.cookie_secure or url.host not in ("localhost", "127.0.0.1")
    or os.getenv("PGHOSTADDR") and not ip_address(os.environ["PGHOSTADDR"]).is_loopback
    or url.port != 5433 or url.database != "purrfect" or url.query):
    raise SystemExit("Check backend/.env and DATABASE_URL: expected local purrfect on port 5433, COOKIE_SECURE=false")`;

// Keep the developer's shell and the app's runtime settings untouched.
export function stepEnv(step, source = process.env) {
  const env = { ...source };
  const remove = key => {
    for (const name of Object.keys(env)) {
      if (name.toUpperCase() === key) delete env[name];
    }
  };
  if (step === "npm test") remove("NEXT_PUBLIC_API_URL");
  if (step === "uv run pytest") {
    remove("CORS_ORIGINS");
    env.CORS_ORIGINS = '["http://localhost:3000"]';
  }
  return env;
}

function command(step) {
  const args = step === "local-db"
    ? ["uv", "run", "--no-sync", "python", "-c", guard]
    : step.split(" ");
  const frontend = args[0] === "npm";
  // npm.cmd requires cmd.exe on Windows. Only fixed task strings reach it.
  if (frontend && windows) args.unshift("cmd.exe", "/d", "/c");
  return [args.shift(), args, {
    cwd: join(root, frontend ? "frontend" : "backend"),
    stdio: "inherit",
    env: stepEnv(step),
  }];
}

function preflight(steps) {
  const version = readFileSync(join(root, ".nvmrc"), "utf8").trim();
  const frontend = steps.some(step => step.startsWith("npm ") || ["servers", "sync-fe"].includes(step));
  const tools = [];
  if (frontend) {
    if (process.versions.node.split(".")[0] !== version) {
      throw new Error("Node.js " + version + " 필요 (현재 " + process.version + "). nvm use " + version + " 후 다시 실행하세요.");
    }
    tools.push(["npm --version", "Node.js 설치와 npm PATH를 확인하세요."]);
  }
  if (steps.includes("local-db")) tools.push(["uv --version", "uv를 설치하고 PATH에서 uv --version을 확인하세요."]);
  if (steps.includes(db) || steps.includes("docker compose stop db")) {
    tools.push(["docker compose version", "Docker Desktop 또는 Docker Compose를 설치하세요."]);
  }
  for (const [step, hint] of tools) {
    const [file, args, options] = command(step);
    const result = spawnSync(file, args, { ...options, stdio: "pipe", encoding: "utf8" });
    if (result.status !== 0) {
      throw new Error(step + " 실패. " + hint + "\n" + (result.error?.message || result.stderr.trim()));
    }
  }
}

const frontendDir = join(root, "frontend");
const marker = dir => join(dir, "node_modules", ".purrfect-ci");

export function fingerprint(dir) {
  const hash = createHash("sha256").update([process.version, process.platform, process.arch].join("/"));
  for (const name of ["package.json", "package-lock.json"]) hash.update(readFileSync(join(dir, name)));
  return hash.digest("hex");
}

export function needsInstall(dir) {
  const modules = join(dir, "node_modules");
  if (!existsSync(marker(dir)) || !existsSync(join(modules, ".package-lock.json"))) return true;
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  return readFileSync(marker(dir), "utf8") !== fingerprint(dir)
    || Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
      .some(name => !existsSync(join(modules, name, "package.json")));
}

function hint(step) {
  if (step === "local-db") return "backend/.env, DATABASE_URL, COOKIE_SECURE와 uv sync 상태를 확인하세요.";
  if (step.startsWith("docker")) return "Docker Desktop 실행 상태와 docker compose ps, 포트 5433을 확인하세요.";
  if (step === "npm ci") return "개발 서버를 끄고 frontend에서 npm ci 오류와 잠금 파일을 확인하세요.";
  if (step === web || step === api) return "이미 실행 중인 서버와 포트, node dev.mjs setup 실행 여부를 확인하세요.";
  if (step.startsWith("uv run alembic")) return "backend에서 uv run alembic current와 heads를 확인하세요.";
  if (step.startsWith("uv sync")) return "backend/uv.lock과 Python 3.14 설치 상태를 확인하세요.";
  if (step.startsWith("uv run python")) return "DB 연결과 마이그레이션, 기본 상품 등록 여부를 확인하세요.";
  return (step.startsWith("npm") ? "frontend" : "backend") + "에서 " + step + " 명령을 다시 실행해 위 오류를 확인하세요.";
}

function createEnv() {
  for (const [folder, file] of [["frontend", ".env.local"], ["backend", ".env"]]) {
    try {
      copyFileSync(join(root, folder, ".env.example"), join(root, folder, file), constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      console.log(folder + "/" + file + " 유지");
    }
  }
}

function servers() {
  const children = new Set();
  let stopping = false;
  function stop(code) {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    for (const child of children) {
      if (!child.pid) continue;
      if (windows) spawnSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
      else {
        try { process.kill(-child.pid, "SIGTERM"); }
        catch (error) { if (error.code !== "ESRCH") throw error; }
      }
    }
  }
  process.once("SIGINT", () => stop(130));
  process.once("SIGTERM", () => stop(143));
  for (const step of [api, web]) {
    const [file, args, options] = command(step);
    const child = spawn(file, args, { ...options, detached: !windows });
    children.add(child);
    child.once("error", error => { console.error(error.message, hint(step)); stop(1); });
    child.once("exit", code => {
      children.delete(child);
      if (!stopping && code !== 0) console.error(step, hint(step));
      stop(code ?? 1);
    });
  }
}

function main(args) {
  const dry = args.includes("--dry-run");
  const [name = "help", ...extra] = args.filter(arg => arg !== "--dry-run");
  if (extra.length || !tasks.has(name)) {
    console.log("node dev.mjs <작업> [--dry-run]");
    for (const [key, [description]] of tasks) console.log(key.padEnd(14), description);
    if (extra.length || !["help", "--help", "-h"].includes(name)) process.exitCode = 2;
    return;
  }
  const [, ...steps] = tasks.get(name);
  if (!dry) preflight(steps);
  for (const task of steps) {
    if (task === "sync-fe" && !needsInstall(frontendDir)) {
      console.log("> 프론트 의존성 변경 없음 · npm ci 생략");
      continue;
    }
    const step = task === "sync-fe" ? "npm ci" : task;
    const labels = { env: "없는 환경 파일만 생성", "local-db": "로컬 DB 설정 확인",
      servers: api + " & " + web };
    console.log("> " + (labels[step] ?? step));
    if (dry) continue;
    if (step === "env") createEnv();
    else if (step === "servers") servers();
    else {
      const stamp = step === "npm ci" ? fingerprint(frontendDir) : null;
      const result = spawnSync(...command(step));
      if (result.status !== 0) {
        if (result.error) console.error(result.error.message);
        console.error(step + " 실패.", hint(step));
        process.exitCode = result.status ?? 1;
        return;
      }
      if (stamp) writeFileSync(marker(frontendDir), stamp);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
