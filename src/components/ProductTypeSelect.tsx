import { useEffect, useState } from "react";
import { useI18n, type MessageKey } from "../i18n";
import {
  builtinProductTypeOptions,
  customProductTypeName,
  listCustomProductTypes,
  type CustomProductType,
} from "../lib/productTypes";

type Props = {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  id?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
};

export function ProductTypeSelect({
  value,
  onChange,
  className = "app-input",
  id,
  allowEmpty = false,
  emptyLabel,
}: Props) {
  const { t } = useI18n();
  const [custom, setCustom] = useState<CustomProductType[]>([]);

  useEffect(() => {
    let alive = true;
    void listCustomProductTypes()
      .then((rows) => {
        if (alive) setCustom(rows);
      })
      .catch(() => {
        if (alive) setCustom([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const orphanCustom =
    customProductTypeName(value) && !custom.some((row) => row.code === value)
      ? value
      : null;

  return (
    <select
      id={id}
      className={className}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {allowEmpty ? <option value="">{emptyLabel ?? t("common.all")}</option> : null}
      {builtinProductTypeOptions().map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.labelKey ? t(opt.labelKey as MessageKey) : opt.value}
        </option>
      ))}
      {custom.length > 0 ? (
        <optgroup label={t("type.customGroup")}>
          {custom.map((row) => (
            <option key={row.id} value={row.code}>
              {row.name}
            </option>
          ))}
        </optgroup>
      ) : null}
      {orphanCustom ? (
        <option value={orphanCustom}>{customProductTypeName(orphanCustom)}</option>
      ) : null}
    </select>
  );
}
