export function key(d: Date) {
  return [
    String(d.getFullYear()).padStart(4, '0'),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

export function localDay(value: string) {
  return new Date(value + 'T12:00:00');
}
export function daysFrom(value: string, delta: number) {
  const d = localDay(value);
  d.setDate(d.getDate() + delta);
  return key(d);
}
export function monthsFrom(value: string, delta: number) {
  const d = localDay(value);
  const n = d.getDate();
  d.setMonth(d.getMonth() + delta + 1, 0);
  d.setDate(Math.min(n, d.getDate()));
  return key(d);
}
export function monthName(value: string) {
  return localDay(value).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
}
export function fullDate(value: string) {
  return localDay(value).toLocaleDateString('es-MX', { dateStyle: 'long' });
}
export function weekOffset(date: Date, firstDayOfWeek: 0 | 1 = 1) {
  return (date.getDay() + 7 - firstDayOfWeek) % 7;
}
export function monthCells(value: string, firstDayOfWeek: 0 | 1 = 1) {
  const d = localDay(value);
  d.setDate(1);
  const month = d.getMonth();
  const cells = [];
  while (d.getMonth() === month) {
    cells.push({
      id: key(d),
      n: d.getDate(),
      start: d.getDate() === 1 ? weekOffset(d, firstDayOfWeek) + 1 : null,
    });
    d.setDate(d.getDate() + 1);
  }
  return cells;
}
export function shortDate(date: string | null) {
  return date
    ? localDay(date).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
    : 'Sin fecha';
}
