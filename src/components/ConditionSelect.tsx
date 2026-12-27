import {
  CONDITION_COMPLETENESS,
  CONDITION_GRADES,
  conditionStatusKey,
  formatCondition,
  parseCondition,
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
  const pair = parseCondition(value);
  const extra = Boolean(value) && !pair.grade && !pair.completeness;

  function emit(grade: string, completeness: string) {
    onChange(formatCondition(grade as "New" | "Used" | "", completeness as "Sealed" | "Complete" | "Incomplete" | ""));
  }

  return (
    <div className="flex flex-wrap gap-2">
      <select
        className={className}
        value={pair.grade}
        onChange={(e) => emit(e.target.value, pair.completeness)}
      >
        {allowEmpty ? <option value="">—</option> : null}
        {CONDITION_GRADES.map((grade) => {
          const key = conditionStatusKey(grade);
          return (
            <option key={grade} value={grade}>
              {key ? t(key) : grade}
            </option>
          );
        })}
      </select>
      <select
        className={className}
        value={pair.completeness}
        onChange={(e) => emit(pair.grade || "New", e.target.value)}
      >
        {allowEmpty ? <option value="">—</option> : null}
        {CONDITION_COMPLETENESS.map((item) => {
          const key = conditionStatusKey(item);
          return (
            <option key={item} value={item}>
              {key ? t(key) : item}
            </option>
          );
        })}
      </select>
      {extra ? <span className="app-muted text-xs">{value}</span> : null}
    </div>
  );
}
