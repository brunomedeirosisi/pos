import React, { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { salesService } from "../services/sales";
import type { SaleReceiptLocale } from "../types/sales";

function resolveLocale(
  value: string | null,
  fallbackLanguage: string,
): SaleReceiptLocale {
  if (value === "en" || value === "pt-BR") {
    return value;
  }
  return fallbackLanguage === "en" ? "en" : "pt-BR";
}

export function SaleReceiptPage(): JSX.Element {
  const { t, i18n } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const locale = resolveLocale(searchParams.get("locale"), i18n.language);
  const autoPrint = searchParams.get("autoprint") === "1";
  const autoPrintedSale = useRef<string | null>(null);

  const receiptQuery = useQuery({
    queryKey: ["sale-receipt", id, locale],
    queryFn: () => {
      if (!id) {
        throw new Error("Missing sale id");
      }
      return salesService.getReceipt(id, locale);
    },
    enabled: Boolean(id),
  });

  useEffect(() => {
    if (
      !autoPrint ||
      !id ||
      receiptQuery.status !== "success" ||
      autoPrintedSale.current === id
    ) {
      return undefined;
    }

    const timer = setTimeout(() => {
      autoPrintedSale.current = id;
      window.print();
    }, 200);
    return () => clearTimeout(timer);
  }, [autoPrint, id, receiptQuery.status]);

  if (receiptQuery.isLoading) {
    return <div className="printable-page">{t("common.loading")}</div>;
  }

  if (receiptQuery.isError || !receiptQuery.data) {
    const error = receiptQuery.error as Error | undefined;
    return (
      <div className="printable-page">
        <div className="printable-card">
          <p className="empty-state">
            {error?.message ?? t("sales.receiptLoadError")}
          </p>
          <button
            type="button"
            className="button secondary"
            onClick={() => navigate(-1)}
          >
            {t("common.back")}
          </button>
        </div>
      </div>
    );
  }

  const receipt = receiptQuery.data;
  const receiptLines = receipt.plain_text.split("\n");

  return (
    <div className="printable-page">
      <div className="printable-actions">
        <button
          type="button"
          className="button secondary"
          onClick={() => navigate(-1)}
        >
          {t("common.back")}
        </button>
        <button
          type="button"
          className="button primary"
          onClick={() => window.print()}
        >
          {t("common.print")}
        </button>
      </div>
      <div className="printable-card matrix-receipt-card">
        <pre className="matrix-receipt-text">
          {receiptLines.map((line, index) => {
            const separator = /^-+$/.test(line.trim());
            const itemValues = /^\s+\d/.test(line);
            const centered = index === 0 || (/^\s+/.test(line) && !itemValues);
            const className = separator
              ? "matrix-receipt-separator"
              : itemValues
                ? "matrix-receipt-line matrix-receipt-item-values"
                : centered
                  ? "matrix-receipt-line matrix-receipt-center"
                  : "matrix-receipt-line";

            return (
              <React.Fragment key={index}>
                {line && (
                  <span className={className} aria-hidden={separator || undefined}>
                    {line}
                  </span>
                )}
                {index < receiptLines.length - 1 ? "\n" : null}
              </React.Fragment>
            );
          })}
        </pre>
      </div>
    </div>
  );
}

export default SaleReceiptPage;
