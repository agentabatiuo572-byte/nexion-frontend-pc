export function financeChannelHref(section: string, row?: string) {
  const params = new URLSearchParams({ section });
  if (row) params.set("row", row);
  return `/finance/channels?${params}`;
}
