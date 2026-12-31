import { useCallback, useEffect, useRef, useState } from "react";
import { locateBrowser } from "../location";
import { centers, type SearchCenter } from "../places";

const fallback = { ...centers.성동구, label: centers.성동구.station };

export function useNearbyCenter(restored?: SearchCenter) {
  const [center, setCenter] = useState<SearchCenter>(restored ?? fallback);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef(0);

  const locate = useCallback(async (initial = false) => {
    const id = ++request.current;
    setLocating(true);
    setMessage("");
    try {
      const result = await locateBrowser();
      if (id === request.current) setCenter(result);
    } catch (error) {
      if (!initial && id === request.current && error instanceof Error) setMessage(error.message);
    } finally {
      if (id === request.current) setLocating(false);
    }
  }, []);

  const invalidate = useCallback(() => { request.current++; }, []);

  useEffect(() => {
    if (restored) return;
    // Strict Mode에서 첫 번째 효과가 정리된 뒤에만 브라우저 측 요청을 시작한다.
    const timer = window.setTimeout(() => { void locate(true); }, 0);
    return () => {
      window.clearTimeout(timer);
      invalidate();
    };
  }, [invalidate, locate, restored]);

  function choose(result: SearchCenter) {
    invalidate();
    setCenter(result);
    setLocating(false);
    setMessage("");
  }

  return { center, locating, message, locate, choose };
}
