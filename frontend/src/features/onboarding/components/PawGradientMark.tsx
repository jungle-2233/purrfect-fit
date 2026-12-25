"use client";

import type { CSSProperties } from "react";
import styles from "./onboarding.module.css";

export type PawAuraTone = "default" | "allergy" | "photo" | "mixed";

interface PawGradientMarkProps {
  tone: PawAuraTone;
  /** 추후 BE 저장/LLM 응답 대기 상태에서만 발가락 꼼지락 + 패드 쿠션 + 미세 기울기가 동작한다. */
  isLoading?: boolean;
}

const AURA_STYLES: Record<PawAuraTone, CSSProperties> = {
  default: {
    "--aura-1": "#4a2f27",
    "--aura-2": "#c47d54",
    "--aura-3": "#ebd3c3",
    "--aura-4": "#35201a",
    "--aura-glow": "rgba(74, 47, 39, 0.14)",
  } as CSSProperties,
  allergy: {
    "--aura-1": "#2d5a43",
    "--aura-2": "#5d8f75",
    "--aura-3": "#e3f0e8",
    "--aura-4": "#4a2f27",
    "--aura-glow": "rgba(45, 90, 67, 0.14)",
  } as CSSProperties,
  photo: {
    "--aura-1": "#4a2f27",
    "--aura-2": "#8c5a14",
    "--aura-3": "#ebd3c3",
    "--aura-4": "#35201a",
    "--aura-glow": "rgba(140, 90, 20, 0.14)",
  } as CSSProperties,
  mixed: {
    "--aura-1": "#4a2f27",
    "--aura-2": "#c47d54",
    "--aura-3": "#5d8f75",
    "--aura-4": "#ebd3c3",
    "--aura-glow": "rgba(74, 47, 39, 0.14)",
  } as CSSProperties,
};

export function PawGradientMark({ tone, isLoading = false }: PawGradientMarkProps) {
  const auraStyle = AURA_STYLES[tone];

  return (
    <>
      <div className={`${styles.ambientHalo} ${styles.auraTransition}`} style={auraStyle} aria-hidden="true" />
      <div
        className={`${styles.pawWrap} ${isLoading ? styles.loading : ""}`}
        style={auraStyle}
        aria-hidden="true"
      >
        <svg className={styles.pawSvg} viewBox="4.4 6 22 19">
          <defs>
            <mask id="onboarding-paw-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
              <path
                className={styles.wigPad}
                fill="white"
                d="M15.4 15.657c-3.337 0-6.16 2.952-6.16 5.647 0 1.925 1.54 2.823 3.208 2.823 1.284 0 1.925-.513 2.952-.513s1.668.513 2.952.513c1.668 0 3.208-.898 3.208-2.823 0-2.695-2.823-5.647-6.16-5.647Z"
              />
              <g fill="white">
                <circle className={`${styles.wigToe} ${styles.wt1}`} cx="7.187" cy="14.116" r="1.925" />
                <circle className={`${styles.wigToe} ${styles.wt2}`} cx="12.063" cy="8.984" r="2.053" />
                <circle className={`${styles.wigToe} ${styles.wt3}`} cx="18.737" cy="8.984" r="2.053" />
                <circle className={`${styles.wigToe} ${styles.wt4}`} cx="23.614" cy="14.116" r="1.925" />
              </g>
            </mask>
            <filter id="onboarding-paw-blur" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="3.8" />
            </filter>
          </defs>

          <g mask="url(#onboarding-paw-mask)">
            <rect x="0" y="0" width="32" height="32" style={{ fill: "var(--aura-1)" }} />
            <g filter="url(#onboarding-paw-blur)">
              <circle className={`${styles.blob} ${styles.blob1}`} cx="9" cy="10" r="9" style={{ fill: "var(--aura-2)" }} />
              <circle className={`${styles.blob} ${styles.blob2}`} cx="22" cy="11" r="8.5" style={{ fill: "var(--aura-3)" }} />
              <circle className={`${styles.blob} ${styles.blob3}`} cx="15" cy="22" r="9" style={{ fill: "var(--aura-4)" }} />
              <circle className={`${styles.blob} ${styles.blob4}`} cx="19" cy="18" r="7" style={{ fill: "var(--aura-3)", opacity: 0.78 }} />
            </g>
          </g>
        </svg>
      </div>
    </>
  );
}
