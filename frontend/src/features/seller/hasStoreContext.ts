import { createContext } from "react";

/** 가게를 만들기 전이거나 면허를 확인하는 중이면 false. 메뉴에 내 계정만 남긴다. */
export const HasStoreContext = createContext(true);
