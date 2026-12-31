import {
  ITEM_CONDITIONS,
  conditionStatusKey,
  conditionTokens,
  toggleCondition,
  type ItemCondition,
} from "../lib/condition";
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
  const selected = conditionTokens(value);
  const extra = Boolean(value) && selected.length === 0;

  function toggle(token: ItemCondition) {
    const next = toggleCondition(value, token);
    if (!allowEmpty && !next) return;
    onChange(next);
  }

  return (
    <div className={`flex flex-col gap-1 ${className === "app-input" ? "" : className}`}>
      {ITEM_CONDITIONS.map((condition) => {
        const key = conditionStatusKey(condition);
        return (
          <label key={condition} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={selected.includes(condition)}
              onChange={() => toggle(condition)}
            />
            {key ? t(key) : condition}
          </label>
        );
      })}
      {extra ? <span className="app-muted text-xs">{value}</span> : null}
    </div>
  );
}
