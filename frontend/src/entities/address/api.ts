import { apiRequest } from "@/lib/apiClient";

export type AddressInput = {
  label: string | null;
  recipientName: string;
  phone: string;
  postalCode: string;
  address: string;
  addressDetail: string | null;
};
export type SavedAddress = AddressInput & { addressId: string; isDefault: boolean };

function path(userId: string, suffix = "") {
  return "/api/users/me/addresses" + suffix + "?expectedUserId=" + encodeURIComponent(userId);
}

export function listAddresses(userId: string) {
  return apiRequest<SavedAddress[]>(path(userId), { cache: "no-store" });
}

export function defaultLocation(userId: string) {
  return apiRequest<{ address: string } | null>(path(userId, "/default/location"), {
    cache: "no-store", signal: AbortSignal.timeout(5000),
  });
}

export function saveAddress(userId: string, body: AddressInput, id?: string) {
  return apiRequest<SavedAddress | void>(path(userId, id ? "/" + id : ""), {
    method: id ? "PATCH" : "POST", body,
  });
}

export function changeDefault(userId: string, id: string) {
  return apiRequest<void>(path(userId, "/" + id + "/default"), { method: "PATCH" });
}

export function deleteAddress(userId: string, id: string) {
  return apiRequest<void>(path(userId, "/" + id), { method: "DELETE" });
}
