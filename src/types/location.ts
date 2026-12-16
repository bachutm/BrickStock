export type LocationKind = "STOCK" | "PROMO";

export type Location = {
  id: number;
  name: string;
  parentId: number | null;
  parentName: string | null;
  notes: string | null;
  kind: LocationKind;
  itemCount: number;
  createdAt: string;
};

export type LocationInput = {
  name: string;
  parentId: number | null;
  notes: string | null;
  kind?: LocationKind;
};
