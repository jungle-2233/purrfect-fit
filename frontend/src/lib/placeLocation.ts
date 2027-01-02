import { loadMapSdk } from "@/lib/kakaoMaps";

export type SearchCenter = { latitude: number; longitude: number; label: string };
export const SEOUL_FOREST_STATION = { latitude: 37.54365, longitude: 127.04469, label: "서울숲역" };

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
