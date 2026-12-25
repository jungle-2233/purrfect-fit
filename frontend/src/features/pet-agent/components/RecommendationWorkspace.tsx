"use client";

import { useRef } from "react";
import { WORKSPACE_HEIGHTS } from "../closetLayout";
import { emptyHomeText } from "../homeProducts";
import { useBriefNotice } from "../hooks/useBriefNotice";
import { useRecommendationWorkspace } from "../hooks/useRecommendationWorkspace";
import { useReturningVisit, useVisitSaver } from "../hooks/useSavedVisit";
import type { SavedVisit } from "../savedVisit";
import type { WorkspaceView } from "../types";
import { HIDE_WHILE_RESTORING } from "../visitStorage";
import { CategoryTabs, ConditionChips } from "./ConditionChipsBar";
import { HomeProductGrid } from "./HomeProductGrid";
import { ProductArea } from "./ProductArea";
import { ProposalBanner } from "./ProposalBanner";
import { RecommendationBuckets } from "./RecommendationBuckets";
import { ScenarioToggleBar } from "./ScenarioToggleBar";
import { StagePanel } from "./StagePanel";

const SWITCH_BUTTON =
  "h-[28px] w-[74px] shrink-0 whitespace-nowrap rounded-[14px] bg-brand text-[12px] font-bold text-white transition hover:bg-brand-hover sm:w-[92px]";

/** 뒤로 가기로 돌아왔으면 보던 상태에서, 새로 들어왔으면 추천 상품 화면에서 시작한다. */
export function RecommendationWorkspace() {
  const { visit, isTakingOver } = useReturningVisit();
  return (
    <>
      {isTakingOver && <script dangerouslySetInnerHTML={{ __html: HIDE_WHILE_RESTORING }} />}
      <Workspace key={visit?.id ?? "new"} visit={visit} isReady={!isTakingOver} />
    </>
  );
}

function Workspace({ visit, isReady }: { visit: SavedVisit | null; isReady: boolean }) {
  const {
    snapshot,
    activePet,
    scenarioId,
    view,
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
    selectedScope,
    setSelectedScope,
    handleSelectScenario,
    handleSendMessage,
    handleConfirmProposal,
    handleUndoOrRejectProposal,
    handleRemoveCondition,
    handleTogglePin,
    handleDismissMismatch,
  } = useRecommendationWorkspace(visit?.snapshot);
  const paneScrollRef = useRef(visit?.scroll.pane ?? 0);
  const saveNow = useVisitSaver({
    visit,
    isReady,
    snapshot,
    getPaneScroll: () => paneScrollRef.current,
  });
  const { noticeText, showNotice } = useBriefNotice();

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
      {/* 메뉴와 아래 테스트 버튼 줄 사이에서 세로 가운데 */}
      <div
        className={`mx-auto grid w-full max-w-[1440px] flex-1 content-center gap-8 px-6 py-[24px] lg:pt-[16px] xl:gap-[48px] xl:px-[120px] lg:grid-cols-[380px_minmax(0,1fr)] xl:grid-cols-[468px_minmax(0,1fr)] ${WORKSPACE_HEIGHTS}`}
      >
        <StagePanel
          activePet={activePet}
          lastNotice={lastNotice}
          inputText={inputText}
          onChangeInput={setInputText}
          selectedScope={selectedScope}
          onChangeScope={setSelectedScope}
          onSend={handleSendMessage}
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
                    onClick={view === "closet" ? handleCloseCloset : handleShowHome}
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

            <div className="mb-[6px] mt-[8px] shrink-0">
              <CategoryTabs
                categoryTab={categoryTab}
                onChangeCategory={setCategoryTab}
                showBasis={view === "results"}
              />
            </div>

            <ProductArea
              view={view}
              arrival={arrival}
              contentKey={`${scenarioId}/${view}/${categoryTab}`}
              paneScrollRef={paneScrollRef}
              noticeText={noticeText}
            >
              {view !== "results" ? (
                <HomeProductGrid
                  products={homeProducts}
                  emptyText={
                    view === "closet"
                      ? "옷장에 이 종류의 상품이 없어요"
                      : emptyHomeText(activePet?.name, categoryTab)
                  }
                  onAction={(product) => showNotice(`${product.actionLabel}는 준비 중이에요`)}
                />
              ) : (
                <div className="space-y-4 px-[10px] pb-[16px] pt-[4px]">
                  <ConditionChips
                    activeConditions={activeConditions}
                    blockedByConditionIds={evaluation.blockedByConditionIds}
                    onRemoveCondition={handleRemoveCondition}
                  />
                  <ProposalBanner
                    proposals={proposals}
                    hasPet={activePet !== null}
                    onConfirm={handleConfirmProposal}
                    onUndoOrReject={handleUndoOrRejectProposal}
                  />
                  <div className="pt-[10px]">
                    <RecommendationBuckets
                      evaluation={evaluation}
                      unfoldsCandidates={arrival === "unfold"}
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

      <ScenarioToggleBar
        scenarioId={scenarioId}
        onSelectScenario={handleSelectScenario}
        onSendTestUtterance={handleSendMessage}
      />
    </div>
  );
}
