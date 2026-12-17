import { formatAdminApiError, guardedFetch } from "./error-messages";
import { supportsDeviceMonthlyTarget, type SkuSeriesCode } from "./device-monthly-target";

export const PRODUCT_SERIES_OPERATION = "e1_product_series_upsert";

export interface ProductSeries {
  code: string;
  name: string;
  ruleFamily: SkuSeriesCode;
  enabled: boolean;
  showInLadder: boolean;
  sortOrder: number;
}

export interface ProductSeriesCatalog {
  revision: number;
  series: ProductSeries[];
  assignments: Record<string, string>;
}

export async function fetchProductSeries(signal?: AbortSignal): Promise<ProductSeriesCatalog> {
  const response = await guardedFetch("/api/admin/config/product-series", { cache: "no-store", signal });
  const body = await response.json() as { code?: number; message?: string; data?: ProductSeriesCatalog };
  if (!response.ok || body.code !== 0 || !body.data)
    throw new Error(formatAdminApiError(body.message, "PRODUCT_SERIES_UNAVAILABLE", "read"));
  const value = body.data;
  if (!Number.isSafeInteger(value.revision) || value.revision < 0 || !value.assignments
    || !Array.isArray(value.series) || !value.series.every(row => row && typeof row.code === "string"
      && typeof row.name === "string" && supportsDeviceMonthlyTarget(row.ruleFamily) && typeof row.enabled === "boolean"
      && typeof row.showInLadder === "boolean" && Number.isSafeInteger(row.sortOrder)))
    throw new Error("PRODUCT_SERIES_UNAVAILABLE");
  return value;
}
