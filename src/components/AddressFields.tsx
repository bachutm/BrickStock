import { useI18n } from "../i18n";
import { COUNTRIES, countryFlagEmoji } from "../lib/country";
import { CountryFlag } from "./CountryFlag";

export type AddressValue = {
  street: string;
  postalCode: string;
  city: string;
  country: string;
};

type Props = {
  value: AddressValue;
  onChange: (next: AddressValue) => void;
};

export function AddressFields({ value, onChange }: Props) {
  const { t } = useI18n();
  return (
    <>
      <label className="flex flex-col gap-1 text-sm">
        <span className="app-muted">{t("field.street")}</span>
        <input
          className="app-input"
          value={value.street}
          onChange={(e) => onChange({ ...value, street: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="app-muted">{t("field.postalCode")}</span>
        <input
          className="app-input"
          value={value.postalCode}
          onChange={(e) => onChange({ ...value, postalCode: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="app-muted">{t("field.city")}</span>
        <input
          className="app-input"
          value={value.city}
          onChange={(e) => onChange({ ...value, city: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="app-muted">{t("field.country")}</span>
        <span className="flex items-center gap-2">
          <CountryFlag code={value.country} />
          <select
            className="app-input flex-1"
            value={value.country}
            onChange={(e) => onChange({ ...value, country: e.target.value })}
          >
            <option value="">{t("common.select")}</option>
            {COUNTRIES.map((row) => (
              <option key={row.code} value={row.code}>
                {countryFlagEmoji(row.code)} {row.name}
              </option>
            ))}
          </select>
        </span>
      </label>
    </>
  );
}
