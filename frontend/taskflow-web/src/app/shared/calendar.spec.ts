import { daysFrom, monthsFrom, monthCells } from './calendar';
it('conserva el día cuando es posible y ajusta febrero', () => {
  expect(monthsFrom('2024-01-31', 1)).toBe('2024-02-29');
  expect(monthsFrom('2024-02-29', 12)).toBe('2025-02-28');
  expect(monthsFrom('2025-01-01', -1)).toBe('2024-12-01');
});
it('alinea el lunes y respeta los límites del mes', () => {
  expect(monthCells('2024-02-01')).toHaveLength(29);
  expect(monthCells('2024-01-05')[0]?.start).toBe(1);
  expect(monthCells('2024-09-01')[0]?.start).toBe(7);
  expect(daysFrom('2025-12-31', 1)).toBe('2026-01-01');
});
it('alinea los días cuando la semana inicia el domingo', () => {
  expect(monthCells('2024-09-01', 0)[0]?.start).toBe(1);
  expect(monthCells('2024-01-05', 0)[0]?.start).toBe(2);
});
