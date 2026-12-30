"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { fetchMyPlace } from "../../placeApi";
import type { SellerPlace } from "../../placeTypes";

type PlaceState = {
  place: SellerPlace | null;
  /** 가게가 있는지 서버에서 확인하지 못했을 때 */
  isUnknown: boolean;
  setPlace: (place: SellerPlace) => void;
  reload: () => Promise<void>;
};

const PlaceContext = createContext<PlaceState>({
  place: null,
  isUnknown: false,
  setPlace: () => {},
  reload: async () => {},
});

export const usePlace = () => useContext(PlaceContext);

type Props = {
  /** null은 가게가 없는 계정, undefined는 서버에서 확인하지 못한 상태다. */
  initialPlace: SellerPlace | null | undefined;
  children: ReactNode;
};

/** 판매자센터의 모든 화면이 같은 가게를 보고, 저장하면 메뉴와 홈도 함께 바뀌게 한다. */
export function PlaceProvider({ initialPlace, children }: Props) {
  const [place, setPlace] = useState(initialPlace);
  const reload = async () => setPlace(await fetchMyPlace());
  return (
    <PlaceContext value={{ place: place ?? null, isUnknown: place === undefined, setPlace, reload }}>
      {children}
    </PlaceContext>
  );
}
