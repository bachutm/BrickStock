import { countryFlagEmoji } from "../lib/country";

export function CountryFlag({ code }: { code: string | null | undefined }) {
  const flag = countryFlagEmoji(code);
  if (!flag) return null;
  return (
    <span className="country-flag" aria-hidden>
      {flag}
    </span>
  );
}
