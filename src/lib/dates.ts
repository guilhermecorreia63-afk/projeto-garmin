export function dayKey(date: Date, timezone = "America/Sao_Paulo"): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function shiftDay(key: string, offset: number): string {
  return new Date(Date.parse(`${key}T12:00:00Z`) + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}
