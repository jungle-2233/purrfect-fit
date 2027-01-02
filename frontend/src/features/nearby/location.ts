import { loadMapSdk } from "@/lib/kakaoMaps";
import type { SearchCenter } from "./places";

export function locateBrowser(): Promise<SearchCenter> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("이 브라우저에서는 현재 위치를 확인할 수 없어요."));
      return;
    }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      resolve({ latitude: coords.latitude, longitude: coords.longitude, label: "현재 위치" });
    }, (error) => {
      const message = error.code === 1
        ? "브라우저에서 위치 접근을 허용해 주세요."
        : "현재 위치를 확인하지 못했어요. 다시 시도하거나 위치를 변경해 주세요.";
      reject(new Error(message));
    }, { timeout: 6000, maximumAge: 60000 });
  });
}

export async function searchAddresses(query: string): Promise<SearchCenter[]> {
  const sdk = await loadMapSdk();
  return new Promise((resolve, reject) => {
    new sdk.services.Geocoder().addressSearch(query, (results, status) => {
      if (status === sdk.services.Status.ZERO_RESULT) return resolve([]);
      if (status !== sdk.services.Status.OK) return reject(new Error("Address search failed"));
      resolve(results.map(({ x, y, address_name }) => ({
        latitude: Number(y), longitude: Number(x), label: address_name,
      })).filter(({ latitude, longitude }) => Number.isFinite(latitude) && Number.isFinite(longitude)));
    });
  });
}

export type LocationOption = SearchCenter & { address?: string; station?: boolean };

async function searchKeywords(query: string): Promise<LocationOption[]> {
  const sdk = await loadMapSdk();
  return new Promise((resolve, reject) => {
    new sdk.services.Places().keywordSearch(query, (results, status) => {
      if (status === sdk.services.Status.ZERO_RESULT) return resolve([]);
      if (status !== sdk.services.Status.OK) return reject(new Error("Keyword search failed"));
      resolve(results.map(place => ({
        latitude: Number(place.y),
        longitude: Number(place.x),
        label: place.place_name,
        address: place.address_name,
        station: place.category_group_code === "SW8",
      })).filter(point => Number.isFinite(point.latitude) && Number.isFinite(point.longitude)));
    });
  });
}

export async function searchLocations(query: string): Promise<LocationOption[]> {
  const [addresses, keywords] = await Promise.allSettled([searchAddresses(query), searchKeywords(query)]);
  const places = keywords.status === "fulfilled" ? keywords.value : [];
  const streets = addresses.status === "fulfilled" ? addresses.value : [];
  const stationName = query.split(/\s+/).at(-1);
  if (stationName?.endsWith("역")) {
    const stations = places.filter(place => place.station && place.label.split(" ")[0] === stationName);
    if (stations.length) return stations;
  }
  if (!places.length && !streets.length && (addresses.status === "rejected" || keywords.status === "rejected")) {
    throw new Error("Location search failed");
  }
  return [...streets, ...places];
}
