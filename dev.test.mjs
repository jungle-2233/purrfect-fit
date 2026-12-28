import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fingerprint, needsInstall, stepEnv } from "./dev.mjs";

test("테스트에만 API 주소와 CORS 기본값을 적용한다", () => {
  const source = {
    NEXT_PUBLIC_API_URL: "http://localhost:18000",
    cors_origins: '["http://localhost:13000"]',
    DATABASE_URL: "local",
  };
  const frontend = stepEnv("npm test", source);
  assert.equal(frontend.NEXT_PUBLIC_API_URL, undefined);
  assert.equal(frontend.cors_origins, source.cors_origins);
  const backend = stepEnv("uv run pytest", source);
  assert.equal(backend.CORS_ORIGINS, '["http://localhost:3000"]');
  assert.equal(backend.cors_origins, undefined);
  assert.equal(backend.DATABASE_URL, "local");
  assert.equal(source.NEXT_PUBLIC_API_URL, "http://localhost:18000");
  assert.deepEqual(stepEnv("npm run dev", source), source);
  assert.deepEqual(stepEnv("npm run build", source), source);
});

test("설치 기록과 패키지, 잠금 파일이 모두 일치할 때만 재설치를 생략한다", t => {
  const temp = mkdtempDisposableSync(join(tmpdir(), "purrfect-sync-"));
  t.after(() => temp.remove());
  const dir = temp.path;
  const modules = join(dir, "node_modules");
  const manifest = join(dir, "package.json");
  const lock = join(dir, "package-lock.json");
  writeFileSync(manifest, '{"dependencies":{"next":"1"}}');
  writeFileSync(lock, "{}");
  assert.equal(needsInstall(dir), true);
  mkdirSync(modules);
  writeFileSync(join(modules, ".package-lock.json"), "{}");
  writeFileSync(join(modules, ".purrfect-ci"), fingerprint(dir));
  assert.equal(needsInstall(dir), true);
  mkdirSync(join(modules, "next"));
  writeFileSync(join(modules, "next", "package.json"), "{}");
  assert.equal(needsInstall(dir), false);
  writeFileSync(lock, '{"lockfileVersion":3}');
  assert.equal(needsInstall(dir), true);
  writeFileSync(lock, "{}");
  writeFileSync(manifest, '{"dependencies":{"next":"2"}}');
  assert.equal(needsInstall(dir), true);
});

function cli(...args) {
  return spawnSync(process.execPath, ["dev.mjs", ...args], {
    cwd: import.meta.dirname,
    env: { ...process.env, PATH: "" },
    encoding: "utf8",
  });
}

test("미리보기는 도구 없이 실행되고 잘못된 작업은 거절한다", () => {
  const preview = cli("check", "--dry-run");
  assert.equal(preview.status, 0);
  assert.match(preview.stdout, /uv run pytest[\s\S]+npm test[\s\S]+npm run build/);
  assert.equal(cli("unknown").status, 2);
});

test("uv가 없으면 DB를 시작하기 전에 해결 방법을 알려 준다", () => {
  const result = cli("be");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /uv --version/);
  assert.doesNotMatch(result.stdout, /docker compose up/);
});
