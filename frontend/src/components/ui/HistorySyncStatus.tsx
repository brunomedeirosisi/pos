import { useTranslation } from "react-i18next";
import type { HistorySync } from "../../hooks/useHistorySync";

export function HistorySyncStatus({ sync }: { sync?: HistorySync }) {
  const { t } = useTranslation();
  if (!sync) return null;
  return (
    <div className="table-actions" aria-label={t("historySync.label")}>
      <small role="status" aria-live="off">
        {t(`historySync.${sync.status}`)}
      </small>
      {sync.pending && (
        <button type="button" className="button secondary" onClick={sync.apply}>
          {sync.pendingItems
            ? t("historySync.newRecords", { count: sync.pendingItems })
            : t("historySync.updates")}
        </button>
      )}
    </div>
  );
}
