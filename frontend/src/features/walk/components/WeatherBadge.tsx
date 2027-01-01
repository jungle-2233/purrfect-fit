import { weatherText, type Weather } from "../weather";

const CLOUD = "M7 15.5a3.5 3.5 0 0 1 .3-7 5 5 0 0 1 9.6 1.2 2.9 2.9 0 0 1-.4 5.8z";
const MOON = "M20 14.2A8 8 0 1 1 9.8 4a6.4 6.4 0 0 0 10.2 10.2z";
const ICONS: Record<Weather["sky"], string> = {
  clear: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4",
  partly: `${CLOUD}M8 5.5V3.8M4.2 7.4 3 6.2M12.4 5.2l.9-1.4`,
  cloudy: CLOUD,
  fog: "M4 8h16M6 12h12M4 16h16",
  rain: `${CLOUD}M8.5 18.2l-.8 2.3M12.5 18.2l-.8 2.3M16.5 18.2l-.8 2.3`,
  snow: `${CLOUD}M8 19.5h.01M12 21h.01M16 19.5h.01`,
};

/** 밤에는 해가 있는 그림 대신 쓴다. */
const NIGHT_ICONS: Partial<Record<Weather["sky"], string>> = { clear: MOON, partly: CLOUD };

/** 만나는 곳의 지금 날씨. 날씨 자료를 쓰는 조건(CC BY 4.0)이라 출처를 함께 적는다. */
export function WeatherBadge({ weather }: { weather: Weather }) {
  return (
    <p data-over-field className="relative z-10 flex lg:fixed lg:top-[92px] lg:left-6 items-center gap-2 self-start justify-self-start rounded-full bg-white/90 py-1.5 pr-3.5 pl-2.5 text-[13px] leading-[1.4] [grid-area:stage] max-[380px]:text-[12px]">
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-5 shrink-0 text-brand">
        <path d={(!weather.isDay && NIGHT_ICONS[weather.sky]) || ICONS[weather.sky]} />
      </svg>
      <span className="whitespace-nowrap">지금 서울숲은 <strong>{weatherText(weather)}</strong></span>
      <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="text-[12px] whitespace-nowrap text-foreground-muted underline underline-offset-2">Open-Meteo</a>
    </p>
  );
}
