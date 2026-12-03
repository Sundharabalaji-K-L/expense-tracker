import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { format } from 'date-fns';
import { useTheme } from '@/theme/ThemeProvider';
import { useStore } from '@/store/useStore';
import { useToast } from '@/components/ui/Toast';
import { allBudgetProgress } from '@/domain/budgets';
import { cycleConfigFromSettings, recentCycles, type Cycle } from '@/domain/cycle';
import { filterTransactions } from '@/domain/analytics';
import { reportToHTML, resolveExportPeriod, transactionsToCSV, type ExportPeriod } from '@/domain/exporters';
import { exportBackup, exportCSV, exportPDF } from '@/services/exporter';
import { DateRangeSheet } from '@/components/Pickers';
import { AppBar, Button, Card, Chip, Note, Radio, Row, Screen, Segmented } from '@/components/ui/Primitives';
import { Icon, TileIcon } from '@/components/ui/Icon';
import { Txt } from '@/components/ui/Txt';

type Format = 'csv' | 'pdf' | 'json';
type PeriodKind = ExportPeriod['kind'];

const FORMATS: { value: Format; title: string; body: string; icon: string; color: string }[] = [
  { value: 'csv', title: 'Transactions spreadsheet', body: 'CSV file · opens in Excel or Google Sheets. One row per transaction.', icon: 'file-delimited-outline', color: '#0f9d58' },
  { value: 'pdf', title: 'Report', body: 'PDF · summary, spending by category, budgets and the transaction list.', icon: 'file-pdf-box', color: '#e03e3e' },
  { value: 'json', title: 'Full backup', body: 'JSON · accounts, categories, budgets, settings and the transactions in the period.', icon: 'cloud-download-outline', color: '#2a78d6' },
];

/** Months offered in the month picker (newest first). */
const MONTHS_SHOWN = 12;

export default function DataSettings() {
  const { colors } = useTheme();
  const toast = useToast();
  const store = useStore();
  const [fmt, setFmt] = useState<Format>('csv');
  const [kind, setKind] = useState<PeriodKind>('month');
  const cfg = cycleConfigFromSettings(store.settings);
  const months = useMemo(() => recentCycles(new Date(), MONTHS_SHOWN, cfg).reverse(), [store.settings.cycleMode, store.settings.cycleStartDay, store.settings.cycleOverrides]); // eslint-disable-line react-hooks/exhaustive-deps
  const [month, setMonth] = useState<Cycle>(months[0]);
  const [dates, setDates] = useState<{ start: Date; end: Date }>(() => ({ start: months[0].start, end: new Date() }));
  const [rangeOpen, setRangeOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const calendarMode = store.settings.cycleMode === 'calendar';
  const period: ExportPeriod = kind === 'all' ? { kind } : kind === 'month' ? { kind, cycle: month } : { kind, start: dates.start, endInclusive: dates.end };
  const resolved = resolveExportPeriod(period, calendarMode);
  const txns = resolved.range ? filterTransactions(store.transactions, { range: resolved.range }) : store.transactions;
  const chosen = FORMATS.find((f) => f.value === fmt)!;

  const download = async () => {
    const ctx = { accounts: store.accounts, categories: store.categories, currency: store.settings.currency, rangeLabel: resolved.label };
    setBusy(true);
    try {
      if (fmt === 'csv') await exportCSV(transactionsToCSV(txns, ctx), `transactions-${resolved.fileTag}`);
      else if (fmt === 'pdf') await exportPDF(reportToHTML(txns, allBudgetProgress(store.budgets, txns), ctx), `expense-report-${resolved.fileTag}`);
      else await exportBackup(JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), period: resolved.label, accounts: store.accounts, categories: store.categories, transactions: txns, budgets: store.budgets, settings: store.settings }, null, 2), `expense-tracker-backup-${resolved.fileTag}`);
      toast(`${chosen.title} ready · ${resolved.label}`, { tone: 'ok' });
    } catch {
      toast('Export could not be completed. Please try again.', { tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <AppBar title="Export & backup" back />

      <Txt v="label" style={{ marginBottom: 8 }}>1 · What to download</Txt>
      {FORMATS.map((f) => {
        const on = f.value === fmt;
        return (
          <Pressable key={f.value} onPress={() => setFmt(f.value)} testID={`export-format-${f.value}`}>
            <Card style={{ borderWidth: 1.5, borderColor: on ? colors.primary : colors.border, marginBottom: 8 }}>
              <Row gap={12}>
                <TileIcon name={f.icon} color={f.color} soft size={40} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt v="bodyStrong">{f.title}</Txt>
                  <Txt v="caption" style={{ marginTop: 2 }}>{f.body}</Txt>
                </View>
                <Radio on={on} />
              </Row>
            </Card>
          </Pressable>
        );
      })}

      <Txt v="label" style={{ marginTop: 8, marginBottom: 8 }}>2 · Which period</Txt>
      <Card>
        <Segmented<PeriodKind>
          options={[{ value: 'all', label: 'All time' }, { value: 'month', label: 'Month' }, { value: 'dates', label: 'Dates' }]}
          value={kind}
          onChange={setKind}
        />
        {kind === 'month' ? (
          <View style={{ marginTop: 12 }}>
            <Row gap={6} style={{ flexWrap: 'wrap' }}>
              {months.map((c) => <Chip key={c.key} label={format(c.start, 'MMM yyyy')} active={c.key === month.key} onPress={() => setMonth(c)} />)}
            </Row>
            <Txt v="caption" style={{ marginTop: 10 }}>{calendarMode ? 'Calendar months.' : 'Months follow your salary cycle'}{calendarMode ? '' : ` · selected: ${month.label}`}</Txt>
          </View>
        ) : null}
        {kind === 'dates' ? (
          <Pressable onPress={() => setRangeOpen(true)} testID="export-dates" style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface2, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border }}>
            <Icon name="calendar-range" size={22} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Txt v="caption">From – to</Txt>
              <Txt v="bodyStrong">{format(dates.start, 'd MMM yyyy')} → {format(dates.end, 'd MMM yyyy')}</Txt>
            </View>
            <Txt v="small" color={colors.primary} style={{ fontWeight: '700' }}>Change</Txt>
          </Pressable>
        ) : null}
        {kind === 'all' ? <Txt v="caption" style={{ marginTop: 10 }}>Everything you have recorded.</Txt> : null}
      </Card>

      <Card style={{ backgroundColor: colors.primarySoft, borderColor: colors.primarySoft }}>
        <Row gap={10}>
          <Icon name="information-outline" size={20} color={colors.primaryInk} />
          <Txt v="small" color={colors.primaryInk} style={{ flex: 1 }} testID="export-summary">
            {chosen.title} · {resolved.label} · {txns.length} transaction{txns.length === 1 ? '' : 's'}
          </Txt>
        </Row>
      </Card>
      <Button label={`Download ${fmt.toUpperCase()}`} icon="download" onPress={download} loading={busy} disabled={fmt !== 'json' && txns.length === 0} testID="export-download" />
      {fmt !== 'json' && txns.length === 0 ? <Txt v="caption" center style={{ marginTop: 8 }}>No transactions in this period.</Txt> : null}

      <Note tone="ok" icon="cloud-check-outline">Your data is automatically backed up to your account and available on any device you sign in to.</Note>
      <DateRangeSheet visible={rangeOpen} onClose={() => setRangeOpen(false)} initial={dates} onApply={(start, end) => { setDates({ start, end }); setRangeOpen(false); }} />
    </Screen>
  );
}
