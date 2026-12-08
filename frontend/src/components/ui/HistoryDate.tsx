import { useTranslation } from "react-i18next";
import { formatDateDdMmYyyy, formatDateTimeDdMmYyyy } from "../../utils/date";

export function HistoryDate({
  date,
  issuedAt,
  timeZone,
}: {
  date?: string | null;
  issuedAt?: string | null;
  timeZone?: string;
}) {
  const { t } = useTranslation();
  return issuedAt ? (
    <>{formatDateTimeDdMmYyyy(issuedAt, "-", timeZone, true)}</>
  ) : (
    <>
      {formatDateDdMmYyyy(date)} <small>({t("historySync.unknownTime")})</small>
    </>
  );
}
