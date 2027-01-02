import { useCallback, useEffect, useRef, useState } from "react";
import { useMockSession } from "@/entities/session/useMockSession";
import { defaultLocation } from "@/entities/address/api";
import { initialCenter } from "../initialCenter";
import { locateBrowser } from "@/lib/browserLocation";
import { searchAddresses } from "../location";
import { centers, type SearchCenter } from "../places";

const fallback = { ...centers.성동구, label: centers.성동구.station };

export function useNearbyCenter(restored?: SearchCenter) {
  const { session, restoring } = useMockSession();
  const owner = session?.userId;
  const manual = useRef(false);
  const [addressOwner, setAddressOwner] = useState(owner);
  const [center, setCenter] = useState<SearchCenter>(restored ?? fallback);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef(0);

  const locate = useCallback(async (initial = false) => {
    if (!initial) manual.current = true;
    const id = ++request.current;
    setLocating(true);
    setMessage("");
    try {
      const result = initial
        ? await initialCenter(locateBrowser, owner ? () => defaultLocation(owner) : undefined,
            searchAddresses, () => id === request.current)
        : await locateBrowser();
      if (id === request.current && result) {
        setAddressOwner(owner);
        setCenter(result);
      }
    } catch (error) {
      if (!initial && id === request.current && error instanceof Error) setMessage(error.message);
    } finally {
      if (id === request.current) setLocating(false);
    }
  }, [owner]);

  const invalidate = useCallback(() => { request.current++; }, []);

  useEffect(() => {
    if (restored || restoring || manual.current) return;
    // Strict Mode에서 첫 번째 효과가 정리된 뒤에만 브라우저 측 요청을 시작한다.
    const timer = window.setTimeout(() => { if (!manual.current) void locate(true); }, 0);
    return () => {
      window.clearTimeout(timer);
      invalidate();
    };
  }, [invalidate, locate, restored, restoring]);

  function choose(result: SearchCenter) {
    manual.current = true;
    invalidate();
    setCenter(result);
    setLocating(false);
    setMessage("");
  }

  const visible = center.label === "기본 배송지" && addressOwner !== owner ? fallback : center;
  return { center: visible, locating, message, locate, choose };
}
