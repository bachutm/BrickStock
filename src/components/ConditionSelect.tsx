import { ITEM_CONDITIONS, isItemCondition } from "../lib/condition";
import { conditionStatusKey } from "../lib/condition";
import { useI18n } from "../i18n";

type Props = {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  allowEmpty?: boolean;
};

export function ConditionSelect({
  value,
  onChange,
  className = "app-input",
  allowEmpty = false,
}: Props) {
  const { t } = useI18n();
  const extra = value && !isItemCondition(value) && value !== "";
  return (
    <select
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {allowEmpty ? <option value="">—</option> : null}
      {ITEM_CONDITIONS.map((condition) => {
        const key = conditionStatusKey(condition);
        return (
          <option key={condition} value={condition}>
            {key ? t(key) : condition}
          </option>
        );
      })}
      {extra ? <option value={value}>{value}</option> : null}
    </select>
  );
}
