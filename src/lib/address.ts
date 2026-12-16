import { countryName } from "./country";

export type AddressParts = {
  street?: string | null;
  postalCode?: string | null;
  city?: string | null;
  country?: string | null;
  address?: string | null;
};

export function formatPostalAddress(parts: AddressParts): string {
  const street = (parts.street ?? "").trim();
  const cityLine = [(parts.postalCode ?? "").trim(), (parts.city ?? "").trim()]
    .filter(Boolean)
    .join(" ");
  const country = countryName(parts.country);
  const structured = [street, cityLine, country].filter(Boolean);
  if (structured.length > 0) return structured.join(", ");
  return (parts.address ?? "").trim();
}
