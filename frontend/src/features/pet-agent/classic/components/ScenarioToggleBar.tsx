"use client";

import { DEV_TEST_UTTERANCES, RECOMMENDATION_SCENARIOS } from "../../fixtures/scenarios";
import type { ScenarioId } from "../../types";

interface ScenarioToggleBarProps {
  scenarioId: ScenarioId;
  onSelectScenario: (id: ScenarioId) => void;
  onSendTestUtterance: (text: string) => void;
}

export function ScenarioToggleBar({
  scenarioId,
  onSelectScenario,
  onSendTestUtterance,
}: ScenarioToggleBarProps) {
  return (
    <footer className="border-t border-surface-border/80 bg-surface">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3 xl:px-[120px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-bold text-foreground-muted">
            탐색용 시나리오 (#38)
          </span>
          {RECOMMENDATION_SCENARIOS.map((scenario) => {
            const isActive = scenario.id === scenarioId;
            return (
              <button
                key={scenario.id}
                type="button"
                onClick={() => onSelectScenario(scenario.id)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  isActive
                    ? "bg-brand text-white"
                    : "bg-surface-muted text-foreground-muted hover:bg-brand-soft hover:text-brand"
                }`}
              >
                {scenario.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-bold text-foreground-muted">
            테스트 발화 (#37 · #39)
          </span>
          {DEV_TEST_UTTERANCES.map((text) => (
            <button
              key={text}
              type="button"
              onClick={() => onSendTestUtterance(text)}
              className="rounded-full border border-surface-border bg-white px-2.5 py-1 text-[11px] text-foreground-muted hover:bg-surface-muted hover:text-foreground"
            >
              {text}
            </button>
          ))}
        </div>
      </div>
    </footer>
  );
}
