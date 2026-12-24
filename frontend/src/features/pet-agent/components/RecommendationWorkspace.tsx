"use client";

import { useRecommendationWorkspace } from "../hooks/useRecommendationWorkspace";
import { ConditionChipsBar } from "./ConditionChipsBar";
import { ProposalBanner } from "./ProposalBanner";
import { RecommendationBuckets } from "./RecommendationBuckets";
import { ScenarioToggleBar } from "./ScenarioToggleBar";
import { StagePanel } from "./StagePanel";

export function RecommendationWorkspace() {
  const {
    activePet,
    scenarioId,
    isHomeMode,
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

  const handleRelaxBlockingCondition = () => {
    const firstBlockingId = evaluation.blockedByConditionIds[0];
    if (firstBlockingId) handleRemoveCondition(firstBlockingId);
  };

  return (
    <div className="flex min-h-[calc(100vh-76px)] flex-col justify-between bg-background">
      <div className="mx-auto grid w-full max-w-[1440px] gap-8 px-6 pb-16 pt-[48px] xl:gap-[48px] xl:px-[120px] lg:grid-cols-[380px_minmax(0,1fr)] xl:grid-cols-[468px_minmax(0,1fr)] lg:items-start">
        <StagePanel
          activePet={activePet}
          lastNotice={lastNotice}
          inputText={inputText}
          onChangeInput={setInputText}
          selectedScope={selectedScope}
          onChangeScope={setSelectedScope}
          onSend={handleSendMessage}
        />

        <section className="space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h1 className="text-[24px] font-black leading-none text-foreground">
              {isHomeMode
                ? `${activePet ? `${activePet.name}를` : "아이에게"} 위한 상품`
                : "조건별 추천 탐색"}
            </h1>
            <div className="flex items-center gap-4 text-[13px] font-medium text-foreground-muted">
              <button
                type="button"
                onClick={() => handleSelectScenario("home")}
                className="hover:text-brand"
              >
                {isHomeMode ? "내 옷장 ›" : "1-1 메인으로 ›"}
              </button>
              <button
                type="button"
                onClick={() => handleSelectScenario("default")}
                className="hover:text-brand"
              >
                전체 보기 ›
              </button>
            </div>
          </div>

          <ConditionChipsBar
            categoryTab={categoryTab}
            onChangeCategory={setCategoryTab}
            activeConditions={activeConditions}
            blockedByConditionIds={evaluation.blockedByConditionIds}
            onRemoveCondition={handleRemoveCondition}
            showConditionChips={!isHomeMode}
          />

          <ProposalBanner
            proposals={proposals}
            hasPet={activePet !== null}
            onConfirm={handleConfirmProposal}
            onUndoOrReject={handleUndoOrRejectProposal}
          />

          <RecommendationBuckets
            isHomeMode={isHomeMode}
            evaluation={evaluation}
            onTogglePin={handleTogglePin}
            onDismissMismatch={handleDismissMismatch}
            onRelaxBlockingCondition={handleRelaxBlockingCondition}
          />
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
