import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/apiClient";
import { cancelReservation } from "../reservations";

export function useReservationHistory<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<"login" | "missing" | "failed">();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result);
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return;
      setError(reason instanceof ApiError && reason.status === 401 ? "login" :
        reason instanceof ApiError && [404, 422].includes(reason.status) ? "missing" : "failed");
    });
    return () => controller.abort();
  }, [load, attempt]);

  function retry() {
    setData(undefined);
    setError(undefined);
    setAttempt((count) => count + 1);
  }

  return { data, error, retry, setData };
}

export function useCancelReservation(reservationId: string, onChange: (value: Awaited<ReturnType<typeof cancelReservation>>) => void) {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function cancel() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      onChange(await cancelReservation(reservationId));
    } catch (error) {
      setError(error instanceof ApiError ? error.message : "취소 결과를 확인하지 못했어요. 다시 시도해 주세요.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return { cancel, pending, error };
}
