import { useRef, useState } from "react";
import { ApiError } from "@/lib/apiClient";
import { createReservation } from "../quoteApi";
import type { ReservationReceipt, ReservationRequest } from "../quote";

export function useReservationSubmit() {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [receipt, setReceipt] = useState<ReservationReceipt | null>(null);
  const [error, setError] = useState("");

  async function submit(data: ReservationRequest) {
    if (inFlight.current || receipt) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      setReceipt(await createReservation(data));
    } catch (error) {
      setError(error instanceof ApiError ? error.message : "신청 결과를 확인하지 못했어요. 같은 조건으로 다시 시도해 주세요.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return { submit, pending, receipt, error };
}
