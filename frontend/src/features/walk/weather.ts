import type { FieldWeather } from "@/components/dog-3d/AnimatedDogViewer";
import { apiRequest } from "@/lib/apiClient";

/** 만나는 곳의 지금 날씨. 뜻은 docs/data-format/walk.md에 있다. */
export type Weather = FieldWeather & { temperatureC: number };
type WeatherReply = { weather: Weather | null; checkAfterSeconds: number };

const RETRY_MS = 60_000; // 서버와 연결되지 않으면 이만큼 뒤에 다시 묻는다
const MOST_MS = 15 * 60_000;

const LABELS: Record<Weather["sky"], [string, string, string]> = {
  clear: ["맑아요", "맑아요", "맑아요"],
  partly: ["구름이 조금 있어요", "구름이 조금 있어요", "구름이 조금 있어요"],
  cloudy: ["흐려요", "흐려요", "흐려요"],
  fog: ["안개가 꼈어요", "안개가 꼈어요", "안개가 꼈어요"],
  rain: ["비가 조금 와요", "비가 와요", "비가 많이 와요"],
  snow: ["눈이 조금 와요", "눈이 와요", "눈이 많이 와요"],
};

/** 예: "비가 와요 7°" */
export const weatherText = ({ sky, strength, temperatureC }: Weather) =>
  `${LABELS[sky][strength - 1]} ${Math.round(temperatureC) || 0}°`; // -0.3도를 "-0"으로 적지 않는다

export const fetchWeather = () => apiRequest<WeatherReply>("/api/walks/weather", { cache: "no-store" });

/**
 * 날씨를 받아 알려 주고, 서버가 새 날씨를 받는 때마다 다시 묻는다. 모두가 같은 때에 물으므로 날씨도 함께 바뀐다.
 * 못 받으면 보던 날씨를 그대로 두고 조금 뒤에 다시 묻는다. 그만둘 때 부를 함수를 돌려준다.
 */
export function watchWeather(onWeather: (weather: Weather | null) => void, fetchIt: () => Promise<WeatherReply> = fetchWeather) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isStopped = false;
  async function ask() {
    let wait = RETRY_MS;
    try {
      const { weather, checkAfterSeconds } = await fetchIt();
      if (isStopped) return;
      onWeather(weather);
      wait = Math.min(MOST_MS, Math.max(1, checkAfterSeconds) * 1000);
    } catch (error) {
      console.error("날씨를 불러오지 못했어요.", error);
    }
    if (!isStopped) timer = setTimeout(ask, wait);
  }
  void ask();
  return () => {
    isStopped = true;
    clearTimeout(timer);
  };
}
