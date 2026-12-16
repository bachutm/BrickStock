import { useI18n } from "../i18n";

type Props = {
  page: number;
  pages: number;
  total: number;
  onPage: (page: number) => void;
};

export function PageBar({ page, pages, total, onPage }: Props) {
  const { t } = useI18n();
  if (total === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="app-btn app-btn-secondary"
        disabled={page <= 0}
        onClick={() => onPage(page - 1)}
      >
        {t("pager.prev")}
      </button>
      <span className="app-muted text-sm">
        {t("pager.page", { current: page + 1, total: pages })}
      </span>
      <button
        type="button"
        className="app-btn app-btn-secondary"
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
      >
        {t("pager.next")}
      </button>
    </div>
  );
}
