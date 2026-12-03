import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { format } from 'date-fns';
import { useTheme } from '@/theme/ThemeProvider';
import { useStore, useUiStore } from '@/store/useStore';
import { useToast } from '@/components/ui/Toast';
import { cycleStartInMonth, defaultStartDay, describeCycleConfig, getCycle, monthKey, nextCycle, ordinal, overrideDay, previousCycle, type CycleConfig } from '@/domain/cycle';
import { daysInMonth, startOfDayLocal } from '@/domain/dates';
import type { CycleStartDay } from '@/domain/types';
import { AppBar, Button, Card, ListItem, Note, Pill, Radio, Row, Screen } from '@/components/ui/Primitives';
import { Txt } from '@/components/ui/Txt';
import { Sheet } from '@/components/ui/Sheet';
import { DayGrid } from '@/components/DayGrid';

/** Months shown for per-month editing, relative to the month the current cycle started in. */
const MONTH_OFFSETS = [-3, -2, -1, 0, 1, 2];

export default function CycleSettings() {
  const { colors } = useTheme();
  const toast = useToast();
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);
  const setCycleOffset = useUiStore((s) => s.setCycleOffset);
  const [mode, setMode] = useState(settings.cycleMode);
  const [startDay, setStartDay] = useState<CycleStartDay>(settings.cycleStartDay);
  const [overrides, setOverrides] = useState<Record<string, number>>(settings.cycleOverrides ?? {});
  const [editing, setEditing] = useState<{ year: number; month0: number } | null>(null);
  const cfg: CycleConfig = { mode, startDay, overrides };
  const current = getCycle(new Date(), cfg);
  const prev = previousCycle(current, cfg);
  const next = nextCycle(current, cfg);
  const fmt = (d: Date) => format(d, 'd MMM yyyy');
  const last = (end: Date) => new Date(end.getTime() - 1);

  const months = useMemo(
    () =>
      MONTH_OFFSETS.map((off) => {
        const first = new Date(current.start.getFullYear(), current.start.getMonth() + off, 1);
        const year = first.getFullYear();
        const month0 = first.getMonth();
        const start = cycleStartInMonth(year, month0, cfg);
        const end = cycleStartInMonth(year, month0 + 1, cfg);
        // A month is locked once its cycle has fully ended, so past summaries never shift.
        const locked = end <= startOfDayLocal(new Date());
        return { year, month0, key: monthKey(year, month0), start, end, custom: overrideDay(year, month0, cfg) !== undefined, isCurrent: off === 0, locked };
      }),
    [current.key, mode, startDay, overrides], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Sets the salary day for one month; choosing the default day clears the override. */
  const setMonthDay = (year: number, month0: number, day: number | null) => {
    const key = monthKey(year, month0);
    setOverrides((o) => {
      const nextO = { ...o };
      if (day === null || day === defaultStartDay(year, month0, { mode, startDay })) delete nextO[key];
      else nextO[key] = day;
      return nextO;
    });
    setEditing(null);
  };

  const save = () => {
    updateSettings({ cycleMode: mode, cycleStartDay: startDay, cycleOverrides: overrides });
    setCycleOffset(0);
    toast('Financial cycle updated', { tone: 'ok' });
    router.back();
  };

  return (
    <Screen>
      <AppBar title="Financial cycle" back />
      <Note tone="info" icon="calendar-sync-outline">Your cycle controls monthly summaries, category budgets, reports and comparisons. Change it whenever your salary date changes.</Note>
      <Pressable onPress={() => setMode('salary')} testID="mode-salary">
        <Card style={{ borderWidth: 1.5, borderColor: mode === 'salary' ? colors.primary : colors.border }}>
          <Row gap={12} center={false}>
            <Radio on={mode === 'salary'} />
            <View style={{ flex: 1 }}>
              <Txt v="h3">Salary-based cycle</Txt>
              <Txt v="muted" style={{ marginTop: 2 }}>Starts on the day your salary is credited and runs until the day before the next credit.</Txt>
            </View>
          </Row>
          {mode === 'salary' ? (
            <View style={{ marginTop: 14 }}>
              <Txt v="label" style={{ marginBottom: 8 }}>Cycle start day</Txt>
              <DayGrid value={startDay} onChange={setStartDay} />
              <Txt v="caption" style={{ marginTop: 8 }}>Used for every month you don&apos;t customise below. If a month is shorter than the chosen day, the cycle starts on that month&apos;s last day.</Txt>
            </View>
          ) : null}
        </Card>
      </Pressable>
      {mode === 'salary' ? (
        <Card>
          <Txt v="label" style={{ marginBottom: 2 }}>Salary date by month</Txt>
          <Txt v="caption" style={{ marginBottom: 6 }}>Salary came on a different day? Tap a month to set the exact date. That month&apos;s cycle starts then, and the previous cycle ends the day before. Past cycles are locked.</Txt>
          {months.map((m, i) => (
            <ListItem
              key={m.key}
              testID={`month-${m.key}`}
              title={format(new Date(m.year, m.month0, 1), 'MMMM yyyy')}
              subtitle={`Salary on ${format(m.start, 'd MMM')} · cycle ${format(m.start, 'd MMM')} → ${format(last(m.end), 'd MMM')}`}
              right={m.locked ? <Pill tone="neutral" icon="lock-outline" label={m.custom ? 'Custom' : 'Past'} /> : m.custom ? <Pill tone="info" label="Custom" /> : m.isCurrent ? <Pill tone="ok" label="Current" /> : undefined}
              chevron={!m.locked}
              last={i === months.length - 1}
              onPress={m.locked ? undefined : () => setEditing({ year: m.year, month0: m.month0 })}
            />
          ))}
        </Card>
      ) : null}
      <Pressable onPress={() => setMode('calendar')} testID="mode-calendar">
        <Card style={{ borderWidth: 1.5, borderColor: mode === 'calendar' ? colors.primary : colors.border }}>
          <Row gap={12} center={false}>
            <Radio on={mode === 'calendar'} />
            <View style={{ flex: 1 }}>
              <Txt v="h3">Calendar month</Txt>
              <Txt v="muted" style={{ marginTop: 2 }}>1st to the last day of each month.</Txt>
            </View>
          </Row>
        </Card>
      </Pressable>
      <Card>
        <Txt v="label" style={{ marginBottom: 6 }}>Preview · {describeCycleConfig(cfg)}</Txt>
        <ListItem title="Previous cycle" subtitle={`${fmt(prev.start)} → ${fmt(last(prev.end))}`} />
        <ListItem title="Current cycle" subtitle={`${fmt(current.start)} → ${fmt(last(current.end))}`} right={<Pill tone="ok" label="Active" />} />
        <ListItem title="Next cycle" subtitle={`${fmt(next.start)} → ${fmt(last(next.end))}`} last />
      </Card>
      {/* Only a default/mode change can regroup past cycles; per-month edits are locked to current and future months. */}
      {mode !== settings.cycleMode || startDay !== settings.cycleStartDay ? (
        <Note tone="warn">Changing the cycle type or default start day regroups past summaries and budgets too.</Note>
      ) : null}
      <Button label="Save cycle settings" icon="check" onPress={save} testID="save-cycle" />
      {editing ? (
        <MonthDaySheet
          year={editing.year}
          month0={editing.month0}
          selected={cycleStartInMonth(editing.year, editing.month0, cfg).getDate()}
          defaultDay={defaultStartDay(editing.year, editing.month0, cfg)}
          custom={overrideDay(editing.year, editing.month0, cfg) !== undefined}
          onSelect={(d) => setMonthDay(editing.year, editing.month0, d)}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Screen>
  );
}

/** Day-of-month picker for one month's salary date. */
function MonthDaySheet({ year, month0, selected, defaultDay, custom, onSelect, onClose }: { year: number; month0: number; selected: number; defaultDay: number; custom: boolean; onSelect: (day: number | null) => void; onClose: () => void }) {
  const { colors } = useTheme();
  const dim = daysInMonth(year, month0);
  const days = Array.from({ length: dim }, (_, i) => i + 1);
  return (
    <Sheet visible onClose={onClose} title={`Salary date · ${format(new Date(year, month0, 1), 'MMMM yyyy')}`} subtitle={`Default is the ${ordinal(defaultDay)}`}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {days.map((d) => {
          const on = d === selected;
          const isDefault = d === defaultDay;
          return (
            <Pressable key={d} testID={`month-day-${d}`} onPress={() => onSelect(d)} style={{ width: '12.8%', aspectRatio: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.primary : colors.surface2, borderWidth: 1, borderColor: on ? colors.primary : isDefault ? colors.primary : colors.border }}>
              <Txt v="small" color={on ? '#fff' : colors.ink} style={{ fontWeight: '700' }}>{d}</Txt>
            </Pressable>
          );
        })}
      </View>
      <Txt v="caption" style={{ marginTop: 10 }}>The outlined day is your default.</Txt>
      {custom ? <Button label={`Reset to default (${ordinal(defaultDay)})`} variant="secondary" icon="restore" onPress={() => onSelect(null)} style={{ marginTop: 12 }} testID="month-day-reset" /> : null}
    </Sheet>
  );
}
