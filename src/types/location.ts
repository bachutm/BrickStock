export type LocationKind = "STOCK" | "PROMO";

export type Location = {
  id: number;
  code: string;
  name: string;
  parentId: number | null;
  parentCode: string | null;
  parentName: string | null;
  notes: string | null;
  kind: LocationKind;
  itemCount: number;
  createdAt: string;
};

export type LocationInput = {
  code: string;
  name: string;
  parentId: number | null;
  notes: string | null;
  kind?: LocationKind;
};
