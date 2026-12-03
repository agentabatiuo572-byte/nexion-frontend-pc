export type SupportAdminIdFilter = number | "NONE";

/** Applied date bounds are inclusive Vietnam calendar days (B216). */
export type AdvisorOrderFilters = {
  createdFrom?: string;
  createdTo?: string;
  supportAdminId?: SupportAdminIdFilter;
};

export function appendAdvisorOrderFilters(params: URLSearchParams, filters: AdvisorOrderFilters): void {
  if (filters.createdFrom) params.set("createdFrom", filters.createdFrom);
  if (filters.createdTo) params.set("createdTo", filters.createdTo);
  if (filters.supportAdminId !== undefined) params.set("supportAdminId", String(filters.supportAdminId));
}
