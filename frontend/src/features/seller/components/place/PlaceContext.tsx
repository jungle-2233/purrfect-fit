"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { SellerPlace } from "../../placeTypes";

type PlaceState = {
  place: SellerPlace | null;
  /** 가게가 있는지 서버에서 확인하지 못했을 때 */
  isUnknown: boolean;
  setPlace: (place: SellerPlace) => void;
};

const PlaceContext = createContext<PlaceState>({ place: null, isUnknown: false, setPlace: () => {} });

export const usePlace = () => useContext(PlaceContext);

type Props = { initialPlace: SellerPlace | null; isUnknown: boolean; children: ReactNode };

/** 판매자센터의 모든 화면이 같은 가게를 보고, 저장하면 메뉴와 홈도 함께 바뀌게 한다. */
export function PlaceProvider({ initialPlace, isUnknown, children }: Props) {
  const [place, setPlace] = useState(initialPlace);
  return <PlaceContext value={{ place, isUnknown, setPlace }}>{children}</PlaceContext>;
}
