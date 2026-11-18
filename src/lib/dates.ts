const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2024-09" becomes "Sep 2024". */
export function formatMonth(ym: string): string {
  const [year, month] = ym.split('-');
  const name = MONTHS[Number(month) - 1];
  return name ? `${name} ${year}` : ym;
}

/** "Sep 2024 to Jun 2025", or "Sep 2024 to present" when there is no end. */
export function formatRange(start: string, end?: string): string {
  if (end === start) return formatMonth(start);
  return `${formatMonth(start)} to ${end ? formatMonth(end) : 'present'}`;
}
