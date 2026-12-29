"use client";

import { useRef } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { WORKSPACE_HEIGHTS } from "../closetLayout";
import { pickTab } from "../../firstProducts";
import { emptyHomeText } from "../../homeProducts";
import { useBriefNotice } from "../hooks/useBriefNotice";
import { useShoppingTurn } from "../../hooks/useShoppingTurn";
import { useFirstProducts } from "../../hooks/useFirstProducts";
import { useRecommendationWorkspace, type ConversationNotice } from "../../hooks/useRecommendationWorkspace";
import { useWorkspaceSaver, useWorkspaceStart, type WorkspaceStart } from "../../hooks/useSavedWorkspace";
import { PageProfile } from "../../pageProfile";
import { tryOnIds } from "../../try-on/readyOutfits";
import { useCardAction } from "../../try-on/useCardAction";
import { useReadyOutfits } from "../../try-on/useReadyOutfits";
import type { WorkspaceView } from "../../types";
import { HIDE_WHILE_RESTORING } from "../../workspaceStorage";
import { CategoryTabs, ConditionChips } from "./ConditionChipsBar";
import { ShoppingSearchSkeleton, ShoppingTurnResults } from "./ShoppingTurnResults";
import { HomeProductGrid } from "./HomeProductGrid";
import { ProductArea } from "./ProductArea";
import { ProposalBanner } from "./ProposalBanner";
import { RecommendationBuckets } from "./RecommendationBuckets";
import { StagePanel } from "./StagePanel";

const SWITCH_BUTTON =
  "h-[28px] w-[74px] shrink-0 whitespace-nowrap rounded-[14px] bg-brand text-[12px] font-bold text-white transition hover:bg-brand-hover sm:w-[92px]";

/** 이 탭에서 마지막에 보던 상태로 시작한다. 없으면 추천 상품 화면으로 시작한다. */
export function RecommendationWorkspace() {
  const profile = useDogProfile();
  const petId = profile.status === "ready" ? profile.dog?.petId : null;
  const start = useWorkspaceStart(profile.status === "loading" ? undefined : petId ?? null);

  return (
    <>
      {start.owner === null && (
        // 서버가 보낸 HTML에서만 실행한다. 브라우저에서 그릴 때는 type을 바꿔 React의 script 경고를 막는다.
        <script
          type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: HIDE_WHILE_RESTORING }}
        />
      )}
      <PageProfile value={profile}><Workspace key={start.key} start={start} profile={profile} /></PageProfile>
    </>
  );
}

function Workspace({ start, profile }: {
  start: WorkspaceStart;
  profile: ReturnType<typeof useDogProfile>;
}) {
  const activePet = profile.status === "ready" ? profile.dog : null;
  const profileNotice = profile.status === "loading"
    ? "등록한 반려견을 확인하는 중이에요."
    : profile.status === "failed" ? "반려견 프로필을 불러오지 못했어요. 새로고침해 주세요." : null;
  const profilePrompt = profile.status === "ready" && profile.needsLogin
    ? "로그인하면 등록한 반려견을 위해 상품을 찾아드려요."
    : "반려견을 등록하면 아이를 위해 상품을 찾아드려요.";
  const {
    snapshot,
    scenarioId,
    view: demoView,
    arrival,
    homeProducts,
    handleShowHome,
    handleOpenCloset,
    handleCloseCloset,
    categoryTab,
    setCategoryTab,
    activeConditions,
    evaluation,
    proposals,
    lastNotice,
    inputText,
    setInputText,
    handleConfirmProposal,
    handleUndoOrRejectProposal,
    handleRemoveCondition,
    handleTogglePin,
    handleDismissMismatch,
  } = useRecommendationWorkspace(activePet, start.snapshot);
  const chat = useShoppingTurn(activePet?.petId ?? null, start.owner, setInputText);
  const turn = chat.turn;
  const isSending = turn?.status === "sending";
  const retryText = turn?.status === "failed" ? turn.text : turn?.status === "restored" ? turn.unsent : undefined;
  const showLiveResults = chat.panel !== null;
  const view = showLiveResults && demoView !== "closet" ? "results" : demoView;
  const turnNotice: ConversationNotice | null = turn && {
    userText: turn.text,
    intent: turn.status === "answered"
      ? (turn.answer.status === "clarification" ? "missing_info" : "search")
      : turn.status === "needs_profile" ? "missing_info" : turn.status === "failed" ? "ai_failure" : "search",
    replyMessage: turn.status === "answered" ? turn.answer.reply
      : turn.status === "restored" ? turn.reply
        : turn.status === "needs_profile" ? profileNotice ?? profilePrompt
      : turn.status === "failed" ? turn.message : "답변을 준비하고 있어요.",
  };
  const paneScrollRef = useRef(start.scroll?.pane ?? 0);
  const saveNow = useWorkspaceSaver(start, activePet?.petId ?? null, snapshot, () => paneScrollRef.current);
  const firstProducts = useFirstProducts(profile);
  const shownProducts = view !== "recommend" || firstProducts === null ? homeProducts
    : firstProducts === "loading" ? "loading" : pickTab(firstProducts, categoryTab);
  const { noticeText, showNotice } = useBriefNotice();
  const { wornProductId, stageRef, onCardAction } = useCardAction(showNotice);
  useReadyOutfits(profile, tryOnIds(view, shownProducts === "loading" ? [] : shownProducts, chat.panel ?? undefined), wornProductId);

  const send = (text = inputText.trim()) => {
    if (!text || isSending || chat.isRestoring || profile.status === "loading") return;
    setInputText(current => (current.trim() === text ? "" : current));
    void chat.send(text);
  };

  const showRecommendations = () => {
    chat.hideResults();
    handleShowHome();
  };

  const startNewChat = () => {
    chat.clear();
    setInputText("");
    showRecommendations();
  };

  const handleRelaxBlockingCondition = () => {
    const firstBlockingId = evaluation.blockedByConditionIds[0];
    if (firstBlockingId) handleRemoveCondition(firstBlockingId);
  };

  const titles: Record<WorkspaceView, string> = {
    recommend: `${activePet?.name ?? "아이"}를 위한 상품`,
    closet: `${activePet?.name ?? "아이"}의 옷장`,
    results: "조건별 추천 탐색",
  };

  return (
    <div data-pet-agent onClickCapture={saveNow} className="flex min-h-[calc(100vh-76px)] flex-col bg-white">
      <div
        className={`mx-auto grid w-full max-w-[1440px] flex-1 content-center gap-8 px-6 py-[24px] max-sm:px-4 lg:pt-[16px] xl:gap-[48px] xl:px-[120px] lg:grid-cols-[380px_minmax(0,1fr)] xl:grid-cols-[468px_minmax(0,1fr)] ${WORKSPACE_HEIGHTS}`}
      >
        <StagePanel
          wornProductId={wornProductId}
          activePet={activePet}
          profileNotice={chat.isRestoring ? "이전 대화를 불러오는 중이에요."
            : turn?.status === "restored" && turn.unsent
              ? "대화가 바뀌었어요. 최신 답변을 확인한 뒤 다시 보내 주세요."
              : profileNotice}
          lastNotice={turnNotice || lastNotice}
          liveConversation={turn ? { previousMessages: chat.previousMessages, activeConditions: chat.activeConditions } : undefined}
          inputText={inputText}
          onChangeInput={setInputText}
          onSend={() => send()}
          isSending={isSending || chat.isRestoring || profile.status === "loading"}
          onRetry={retryText && activePet ? () => send(retryText) : undefined}
          onStartNewChat={activePet && turn ? startNewChat : undefined}
          stageRef={stageRef}
        />

        {/* 넓은 화면에서는 높이를 왼쪽(강아지~입력창)에 맞춘다. */}
        <section className="lg:relative">
          <div className="flex flex-col lg:absolute lg:inset-0">
            <div className="flex min-h-[28px] shrink-0 flex-wrap items-center justify-between gap-2">
              <h1 className="whitespace-nowrap text-[20px] font-black sm:text-[24px] leading-none text-foreground">
                {titles[view]}
              </h1>
              {/* 지금 보고 있지 않은 화면으로 가는 버튼만 보여 준다. 채팅 결과에서는 둘 다 보인다. */}
              <div className="ml-auto flex shrink-0 gap-1.5 sm:gap-2">
                {view !== "recommend" && (
                  <button
                    type="button"
                    onClick={view === "closet" ? handleCloseCloset : showRecommendations}
                    className={SWITCH_BUTTON}
                  >
                    추천 상품
                  </button>
                )}
                {view !== "closet" && (
                  <button type="button" onClick={handleOpenCloset} className={SWITCH_BUTTON}>
                    내 옷장
                  </button>
                )}
              </div>
            </div>

            {(!showLiveResults || view === "closet") && <div className="mb-[6px] mt-[8px] shrink-0">
              <CategoryTabs
                categoryTab={categoryTab}
                onChangeCategory={setCategoryTab}
                showBasis={view === "results"}
              />
            </div>}

            <ProductArea
              view={view}
              arrival={showLiveResults && view === "results" ? "replace" : arrival}
              contentKey={view === "results" && chat.panel
                ? `${chat.panel.sessionId}/${chat.panel.conditions[0]}`
                : `${scenarioId}/${view}/${categoryTab}`}
              paneScrollRef={paneScrollRef}
              noticeText={noticeText || (showLiveResults && isSending ? "답변 준비 중 · 이전 추천이에요"
                : showLiveResults && turn?.status === "failed" ? "이전 추천을 표시하고 있어요" : null)}
            >
              {view !== "results" ? (
                <HomeProductGrid
                  products={shownProducts}
                  emptyText={
                    view === "closet"
                      ? "옷장에 이 종류의 상품이 없어요"
                      : emptyHomeText(activePet, categoryTab)
                  }
                  wornProductId={wornProductId}
                  onAction={onCardAction}
                />
              ) : chat.panel ? (
                <div className="pt-6" aria-busy={isSending}>
                  <ShoppingTurnResults
                    answer={chat.panel}
                    question={turn?.status === "answered" && turn.answer.status === "clarification"
                      ? turn.text : ""}
                    wornProductId={wornProductId}
                    onTryOn={(productId) => onCardAction({ productId, actionLabel: "입혀보기" })}
                  />
                </div>
              ) : showLiveResults && isSending ? (
                <ShoppingSearchSkeleton />
              ) : (
                <div className="space-y-4 px-[10px] pb-[16px] pt-[4px]">
                  <ConditionChips
                    activeConditions={activeConditions}
                    blockedByConditionIds={evaluation.blockedByConditionIds}
                    onRemoveCondition={handleRemoveCondition}
                  />
                  <ProposalBanner
                    proposals={proposals}
                    onConfirm={handleConfirmProposal}
                    onUndoOrReject={handleUndoOrRejectProposal}
                  />
                  <div className="pt-[10px]">
                    <RecommendationBuckets
                      evaluation={evaluation}
                      onTogglePin={handleTogglePin}
                      onDismissMismatch={handleDismissMismatch}
                      onRelaxBlockingCondition={handleRelaxBlockingCondition}
                    />
                  </div>
                </div>
              )}
            </ProductArea>
          </div>
        </section>
      </div>

    </div>
  );
}
