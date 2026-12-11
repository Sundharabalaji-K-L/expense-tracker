import { getCycle } from '@/domain/cycle';
import { resolveExportPeriod } from '@/domain/exporters';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

describe('export period', () => {
  test('all time has no range', () => {
    expect(resolveExportPeriod({ kind: 'all' }, false)).toEqual({ range: null, label: 'All time', fileTag: 'all-time' });
  });

  test('a month uses the financial cycle and is named after its start month', () => {
    const cycle = getCycle(d(2026, 11, 9), { mode: 'salary', startDay: 30 });
    const r = resolveExportPeriod({ kind: 'month', cycle }, false);
    expect(r.range).toEqual({ start: d(2026, 10, 30), end: d(2026, 11, 30) });
    expect(r.label).toBe('Oct 2026 cycle (30 Oct – 29 Nov)');
    expect(r.fileTag).toBe('2026-10');
  });

  test('calendar months get a plain month label', () => {
    const cycle = getCycle(d(2026, 11, 9), { mode: 'calendar', startDay: 1 });
    expect(resolveExportPeriod({ kind: 'month', cycle }, true).label).toBe('Nov 2026');
  });

  test('a date range includes the whole end day', () => {
    const r = resolveExportPeriod({ kind: 'dates', start: d(2026, 11, 3), endInclusive: new Date(2026, 10, 18, 15, 30) }, false);
    expect(r.range).toEqual({ start: d(2026, 11, 3), end: d(2026, 11, 19) });
    expect(r.label).toBe('3 Nov – 18 Nov 2026');
    expect(r.fileTag).toBe('2026-11-03_to_2026-11-18');
  });

  test('a single date and a reversed range both work', () => {
    expect(resolveExportPeriod({ kind: 'dates', start: d(2026, 11, 3), endInclusive: d(2026, 11, 3) }, false)).toMatchObject({ label: '3 Nov 2026', fileTag: '2026-11-03' });
    expect(resolveExportPeriod({ kind: 'dates', start: d(2027, 1, 2), endInclusive: d(2026, 12, 30) }, false).label).toBe('30 Dec 2026 – 2 Jan 2027');
  });
});
