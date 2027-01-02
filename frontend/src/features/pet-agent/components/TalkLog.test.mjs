import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const src = new URL("../../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name === "next/link") return next("next/link.js", context);
    if (name === "../profile-change/ProfileChangeCard") {
      return { url: "data:text/javascript,export function ProfileChangeCard() { return null; }", shortCircuit: true };
    }

    const isLocal = name.startsWith("@/") || (name.startsWith(".") && context.parentURL?.startsWith(src.href));
    if (!isLocal) return next(name, context);
    const base = name.startsWith("@/") ? new URL(name.slice(2), src) : new URL(name, context.parentURL);
    const file = ["", ".ts", ".tsx"].map(ext => new URL(base.href + ext)).find(url => existsSync(url));
    return file ? { url: file.href, shortCircuit: true } : next(name, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx") || !url.startsWith(src.href)) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { TalkLog } = await import("./TalkLog.tsx");

function renderTalk(turn, approvalNotice) {
  return renderToStaticMarkup(createElement(TalkLog, {
    chat: { previousMessages: [], activeConditions: [] },
    turn,
    facts: [],
    needsLogin: false,
    approvalNotice,
  }));
}

test("추천과 복원된 답변에서 호텔 견적 화면을 여는 링크를 표시한다", () => {
  const href = "/nearby/d6aa1fc3-7a39-5510-8225-64e8f3d557a7/quote?service=hotel";
  const reply = `호텔 업체\n달밤 강아지 호텔 · 300m\n[견적 확인](${href})`;
  const fresh = renderTalk({ status: "answered", text: "호텔 찾아줘", answer: { reply } });
  const restored = renderTalk({ status: "restored", text: "호텔 찾아줘", reply });

  for (const html of [fresh, restored]) {
    assert.ok(html.includes(`href="${href}"`));
    assert.match(html, />견적 확인<\/a>/);
  }
});

test("이전 교체 안내가 있어도 새 요청의 실패 메시지와 재시도를 보여 준다", () => {
  const html = renderTalk({
    status: "failed", text: "다른 옷을 찾아 줘", message: "추천을 확인하지 못했어요.",
  }, "장바구니에서 교체했어요.");

  assert.match(html, /추천을 확인하지 못했어요/);
  assert.match(html, /다시 시도/);
  assert.doesNotMatch(html, /장바구니에서 교체했어요/);
});

test("교체 승인이 없는 새 답변은 이전 교체 안내로 바꾸지 않는다", () => {
  const html = renderTalk({
    status: "answered", text: "다른 옷을 찾아 줘", answer: { reply: "새 후보를 찾았어요." },
  }, "장바구니에서 교체했어요.");

  assert.match(html, /새 후보를 찾았어요/);
  assert.doesNotMatch(html, /장바구니에서 교체했어요/);
});

test("교체 승인에 대한 답변에는 기존 장바구니 적용 안내를 보여 준다", () => {
  const html = renderTalk({
    status: "answered", text: "교체 승인",
    answer: { reply: "교체 요청을 확인했어요.", replacement: { approved: true } },
  }, "장바구니에서 교체했어요.");

  assert.match(html, /장바구니에서 교체했어요/);
  assert.doesNotMatch(html, /교체 요청을 확인했어요/);
});

test("교체 대화 복원 시 기존 장바구니 적용 안내를 보여 준다", () => {
  const html = renderTalk({
    status: "restored", text: "교체 승인", reply: "교체 요청을 확인했어요.",
  }, "교체는 승인됐어요. 장바구니 적용은 확인하지 못했어요.");

  assert.match(html, /장바구니 적용은 확인하지 못했어요/);
  assert.doesNotMatch(html, /교체 요청을 확인했어요/);
});
