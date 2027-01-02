// 실행: node --test src/features/penpal/adminApi.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve: (name, context, next) =>
    next(name.startsWith("@/") ? new URL(`../../${name.slice(2)}.ts`, import.meta.url).href : name, context),
});
const { fetchReports, handleReport } = await import("./adminApi.ts");
const { adminFailure } = await import("../../lib/adminReports.ts");
const { ApiError } = await import("../../lib/apiClient.ts");

test("정지하기, 풀기, 그대로 두기를 다르게 보낸다", async () => {
  const requests = [];
  globalThis.fetch = async (url, { method = "GET", body }) => {
    requests.push([method, url, body]);
    return Response.json({});
  };
  await fetchReports("handled", 2);
  await handleReport("r1", true);
  await handleReport("r1", false);
  await handleReport("r1");
  const url = "/api/admin/penpal-reports";
  assert.deepEqual(requests, [
    ["GET", `${url}?status=handled&page=2`, undefined],
    ["POST", `${url}/r1/handle`, '{"isSuspended":true}'],
    ["POST", `${url}/r1/handle`, '{"isSuspended":false}'],
    ["POST", `${url}/r1/handle`, "{}"],
  ]);
});

test("열지 못한 까닭을 나눈다", () => {
  const kinds = [401, 403, 404, 422, 500].map((status) => adminFailure(new ApiError(status, "")));
  assert.deepEqual(kinds, ["login", "forbidden", "missing", "missing", "failed"]);
  assert.equal(adminFailure(new TypeError("Failed to fetch")), "failed");
});
