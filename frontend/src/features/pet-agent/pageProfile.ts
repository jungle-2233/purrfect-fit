import { createContext } from "react";
import type { useDogProfile } from "@/entities/pet/useDogProfile";

/** 이 화면이 받아 둔 강아지 정보. 상품 창이 열릴 때마다 다시 받느라 기다리지 않게 한다. */
export const PageProfile = createContext<ReturnType<typeof useDogProfile>>({ status: "loading" });
