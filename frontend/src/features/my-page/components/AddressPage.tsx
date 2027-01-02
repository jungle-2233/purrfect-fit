"use client";

import { useEffect, useState, type FormEvent } from "react";
import { LoginCard } from "@/components/LoginCard";
import { useConfirm } from "@/components/useConfirm";
import { ApiError } from "@/lib/apiClient";
import { addressError, type AddressAction } from "../addressError";
import { useMockSession } from "@/entities/session/useMockSession";
import {
  changeDefault, deleteAddress, listAddresses, saveAddress, type SavedAddress,
} from "@/entities/address/api";
import { MyPageFrame } from "./MyPageFrame";

const panel = "rounded-2xl border border-(--line) bg-white p-5";
const button = "min-h-11 rounded-xl border border-(--line) px-4 text-sm font-bold hover:bg-(--field) disabled:opacity-50";
const primary = "min-h-11 rounded-xl bg-brand px-5 text-sm font-bold text-white disabled:opacity-50";
const fields = [
  ["label", "별칭 (선택)", "집, 회사 등", 30],
  ["recipientName", "받는 분", "이름", 40],
  ["phone", "휴대폰 번호", "010-1234-5678", 13],
  ["postalCode", "우편번호", "숫자 5자리", 5],
  ["address", "기본 주소", "도로명과 건물번호 또는 지번", 120],
  ["addressDetail", "상세 주소 (선택)", "동, 호수 등", 100],
] as const;

function AddressBook({ userId }: { userId: string }) {
  const { confirm, dialog } = useConfirm();
  const [rows, setRows] = useState<SavedAddress[] | null>(null);
  const [editing, setEditing] = useState<SavedAddress | "new" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const current = editing === "new" ? null : editing;

  useEffect(() => {
    let active = true;
    listAddresses(userId).then(data => {
      if (active) setRows(data);
    }).catch(error => {
      if (active) setError(addressError("list", error instanceof ApiError ? error : undefined));
    });
    return () => { active = false; };
  }, [userId, reload]);

  function refresh() {
    setRows(null);
    setError("");
    setReload(n => n + 1);
  }

  async function run(kind: AddressAction, action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setEditing(null);
      refresh();
    } catch (error) {
      setError(addressError(kind, error instanceof ApiError ? error : undefined));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    void run("save", () => saveAddress(userId, {
      label: value("label") || null, recipientName: value("recipientName"), phone: value("phone"),
      postalCode: value("postalCode"), address: value("address"), addressDetail: value("addressDetail") || null,
    }, current?.addressId));
  }

  return (
    <>
      {dialog}
      <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">내 배송지 {rows && <span className="text-brand">{rows.length} / 10</span>}</h2>
          {rows && !editing && <button className={primary} disabled={busy || rows.length >= 10}
            onClick={() => { setEditing("new"); setError(""); }}>배송지 추가</button>}
        </div>
        <p className="mt-3 text-sm text-(--sub)">첫 배송지는 기본으로 지정돼요. 주문서에 자동 입력되고, 현재 위치를 확인할 수 없을 때 기본 주소를 카카오에서 검색해 주변 업체를 보여 드려요.</p>
      </div>
      {error && <p role="alert">{error} {!rows && <button className={button} onClick={refresh}>다시 시도</button>}</p>}
      {!rows && !error && <p role="status">배송지를 불러오는 중이에요.</p>}
      {editing ? (
        <form className={panel} onSubmit={submit}>
          <h2 className="mb-4 text-lg font-bold">{current ? "배송지 수정" : "배송지 추가"}</h2>
          <p className="mb-4 text-sm text-(--sub)">테스트용 서비스입니다. 실제 이름, 연락처, 주소 대신 예시 정보를 입력해 주세요.</p>
          <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
            {fields.map(([key, title, placeholder, maxLength]) => (
              <label key={key} className={key.startsWith("address") ? "sm:col-span-2" : ""}>
                <span className="text-sm font-bold">{title}</span>
                <input className="mt-1 block min-h-11 w-full rounded-xl border border-(--line) px-3"
                  name={key} defaultValue={current?.[key] ?? ""} placeholder={placeholder}
                  required={key !== "label" && key !== "addressDetail"} maxLength={maxLength}
                  type={key === "phone" ? "tel" : "text"} inputMode={key === "postalCode" ? "numeric" : undefined}
                  pattern={key === "postalCode" ? "[0-9]{5}" : undefined} />
              </label>
            ))}
            <div className="flex gap-2 sm:col-span-2">
              <button className={primary}>저장</button>
              <button type="button" className={button} onClick={() => { setEditing(null); setError(""); }}>취소</button>
            </div>
          </fieldset>
        </form>
      ) : rows?.map(row => (
        <article className={panel} key={row.addressId}>
          <h2 className="break-words font-bold">{row.label || row.recipientName}
            {row.isDefault && <span className="ml-2 rounded-full bg-(--chip) px-3 py-1 text-xs text-brand">기본 배송지</span>}
          </h2>
          <p className="mt-3 break-words">({row.postalCode}) {row.address} {row.addressDetail}</p>
          <p className="mt-1 text-sm text-(--sub)">{row.recipientName} · {row.phone}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {!row.isDefault && <button className={button} disabled={busy}
              onClick={() => void run("default", () => changeDefault(userId, row.addressId))}>기본 배송지로 지정</button>}
            <button className={button} disabled={busy} onClick={() => { setEditing(row); setError(""); }}>수정</button>
            <button className={button} disabled={busy} onClick={async () => {
              const detail = row.isDefault && rows.length > 1 ? "남은 배송지 중 가장 최근에 등록한 곳이 기본 배송지가 돼요." : "삭제한 배송지는 복구할 수 없어요.";
              if (await confirm("이 배송지를 삭제할까요?", "삭제", { detail, isDanger: true })) {
                await run("delete", () => deleteAddress(userId, row.addressId));
              }
            }}>삭제</button>
          </div>
        </article>
      ))}
      {!editing && rows?.length === 0 && <p className={panel}>등록된 배송지가 없어요.</p>}
    </>
  );
}

export function AddressPage() {
  const { session, restoring } = useMockSession();
  return (
    <MyPageFrame title="배송지 관리">
      {session ? <AddressBook key={session.userId} userId={session.userId} /> : restoring ?
        <p role="status">로그인 정보를 확인하고 있어요.</p> :
        <LoginCard next="/my-page/addresses">로그인하면 배송지를 관리할 수 있어요.</LoginCard>}
    </MyPageFrame>
  );
}
