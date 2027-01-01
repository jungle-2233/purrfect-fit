import { useEffect, useState } from "react";
import { watchWeather, type Weather } from "../weather";

/** 만나는 곳의 지금 날씨. 아직 모르거나 받지 못했으면 null */
export function useWeather(): Weather | null {
  const [weather, setWeather] = useState<Weather | null>(null);
  useEffect(() => watchWeather(setWeather), []);
  return weather;
}
