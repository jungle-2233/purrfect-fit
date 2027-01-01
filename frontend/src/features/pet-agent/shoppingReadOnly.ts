import { createContext } from "react";

/** 상품 상세 창도 같은 턴에 속한다. 탭 이동과 상세 열람은 계속 허용한다. */
export const ShoppingReadOnly = createContext(false);
