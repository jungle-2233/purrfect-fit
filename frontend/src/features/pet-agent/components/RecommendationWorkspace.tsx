"use client";

import { emptyHomeText } from "../homeProducts";
import { useBriefNotice } from "../hooks/useBriefNotice";
import { useRecommendationWorkspace } from "../hooks/useRecommendationWorkspace";
import { CategoryTabs, ConditionChips } from "./ConditionChipsBar";
import { HomeProductGrid } from "./HomeProductGrid";
import { ProductArea } from "./ProductArea";
import { ProposalBanner } from "./ProposalBanner";
import { RecommendationBuckets } from "./RecommendationBuckets";
import { ScenarioToggleBar } from "./ScenarioToggleBar";
import { StagePanel } from "./StagePanel";

const SWITCH_BUTTON = "h-[28px] w-[74px] whitespace-nowrap rounded-[14px] text-[12px] font-bold transition sm:w-[92px]";

export function RecommendationWorkspace() {
  const {
    activePet,
    scenarioId,
    isHomeMode,
    isClosetOpen,
    doorPhase,
    homeProducts,
    handleToggleCloset,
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
  } = useRecommendationWorkspace();
  const { noticeText, showNotice } = useBriefNotice();

  const handleRelaxBlockingCondition = () => {
    const firstBlockingId = evaluation.blockedByConditionIds[0];
    if (firstBlockingId) handleRemoveCondition(firstBlockingId);
  };

  const homeTitle = isClosetOpen
    ? `${activePet?.name ?? "아이"}의 옷장`
    : `${activePet ? `${activePet.name}를` : "아이에게"} 위한 상품`;
  const homeSwitchLabel = isClosetOpen ? "추천 상품" : "내 옷장";

  return (
    <div className="flex min-h-[calc(100vh-76px)] flex-col bg-white">
      {/* 메뉴와 아래 테스트 버튼 줄 사이에서 세로 가운데. 화면이 낮아도 위아래로 24px은 띄운다. */}
      <div className="mx-auto grid w-full max-w-[1440px] flex-1 content-center gap-8 px-6 py-[24px] xl:gap-[48px] xl:px-[120px] lg:grid-cols-[380px_minmax(0,1fr)] xl:grid-cols-[468px_minmax(0,1fr)]">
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
            <div className="flex h-[28px] shrink-0 items-center justify-between gap-2">
              <h1 className="whitespace-nowrap text-[20px] font-black sm:text-[24px] leading-none text-foreground">
                {isHomeMode ? homeTitle : "조건별 추천 탐색"}
              </h1>
              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={isHomeMode ? handleToggleCloset : () => handleSelectScenario("home")}
                  className={`${SWITCH_BUTTON} bg-brand text-white hover:bg-brand-hover`}
                >
                  {isHomeMode ? homeSwitchLabel : "1-1 메인으로"}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectScenario("default")}
                  className={`${SWITCH_BUTTON} border border-surface-border bg-surface text-foreground-muted hover:bg-surface-muted`}
                >
                  전체 보기
                </button>
              </div>
            </div>

            <div className="mb-[6px] mt-[8px] shrink-0">
              <CategoryTabs
                categoryTab={categoryTab}
                onChangeCategory={setCategoryTab}
                showBasis={!isHomeMode}
              />
            </div>

            <ProductArea
              inCloset={isClosetOpen}
              doorPhase={doorPhase}
              contentKey={`${scenarioId}/${isClosetOpen}/${categoryTab}`}
              noticeText={noticeText}
            >
              {isHomeMode ? (
                <HomeProductGrid
                  products={homeProducts}
                  inCloset={isClosetOpen}
                  emptyText={
                    isClosetOpen
                      ? "옷장에 이 종류의 상품이 없어요"
                      : emptyHomeText(activePet?.name, categoryTab)
                  }
                  onAction={(product) =>
                    isClosetOpen
                      ? showNotice(`${product.actionLabel}는 준비 중이에요`)
                      : handleTogglePin(product.productId)
                  }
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
