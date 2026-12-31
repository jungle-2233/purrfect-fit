export type Kind = "grooming" | "hotel";
export type Entry = {
  kind: Kind; name: string; date: string; service: string; rating: number; body: string; mine?: boolean;
};

export type ReviewRow = Entry & { key: string; placeName: string; href: string };
