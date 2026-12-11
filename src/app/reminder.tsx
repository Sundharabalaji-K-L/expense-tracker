import React, { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, Platform, Pressable, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { format } from 'date-fns';
import { useTheme } from '@/theme/ThemeProvider';
import { useStore } from '@/store/useStore';
import { useToast } from '@/components/ui/Toast';
import { dismissToday, isAlarmMode, markNoSpend, reminderNote, snooze, snoozeOptions } from '@/domain/reminders';
import { formatDateLong } from '@/domain/dates';
import { setReminderScreenOpen, syncReminderSchedule } from '@/services/notifications';
import { Button, Row } from '@/components/ui/Primitives';
import { Icon } from '@/components/ui/Icon';
import { Txt } from '@/components/ui/Txt';

/** Repeating alarm vibration (ms): buzz, pause, buzz, long pause. */
const ALARM_VIBRATION = [0, 700, 300, 700, 1200];

/**
 * Daily reminder. In alarm mode it is a full-screen alarm that vibrates until the user acts;
 * otherwise (and for picking a snooze time) it is a bottom sheet over the current screen.
 */
export default function Reminder() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { colors } = useTheme();
  const toast = useToast();
  const settings = useStore((s) => s.settings.reminder);
  const setReminderState = useStore((s) => s.setReminderState);
  const [later, setLater] = useState(mode === 'later');
  const now = useMemo(() => new Date(), []);
  const options = useMemo(() => snoozeOptions(now, settings), [now, settings]);
  const alarm = isAlarmMode(settings) && !later;
  const note = reminderNote(settings);

  // Tell the notification layer this screen is up, so a new ring doesn't open a second copy.
  useEffect(() => {
    setReminderScreenOpen(true);
    return () => setReminderScreenOpen(false);
  }, []);

  // Keep vibrating like an alarm until the user picks an action (native only).
  useEffect(() => {
    if (!alarm || Platform.OS === 'web') return;
    Vibration.vibrate(ALARM_VIBRATION, true);
    return () => Vibration.cancel();
  }, [alarm]);

  const close = () => {
    Vibration.cancel();
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };

  const noSpend = () => {
    setReminderState((s) => markNoSpend(s, new Date()));
    void syncReminderSchedule();
    toast('Got it. No more reminders today.', { tone: 'ok' });
    close();
  };
  const addExpense = () => {
    close();
    router.push('/transaction/edit?type=expense');
  };
  const pick = (at: Date) => {
    setReminderState((s) => snooze(s, at));
    void syncReminderSchedule();
    toast(`Reminder set for ${format(at, 'h:mm a')}`, { tone: 'ok' });
    close();
  };
  const dismiss = () => {
    setReminderState((s) => dismissToday(s, new Date()));
    void syncReminderSchedule();
    close();
  };

  if (alarm) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
          <RingingBell color={colors.primary} soft={colors.primarySoft} />
          <Txt v="display" tabular style={{ fontSize: 56, lineHeight: 64, marginTop: 28 }}>{format(now, 'h:mm')}<Txt v="h2" color={colors.ink2}> {format(now, 'a')}</Txt></Txt>
          <Txt v="muted" style={{ marginTop: 2 }}>{formatDateLong(now)}</Txt>
          <Txt v="h1" center style={{ marginTop: 26 }}>Did you spend anything today?</Txt>
          <View style={{ marginTop: 14, alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 16, flexDirection: 'row', gap: 10 }}>
            <Icon name="note-text-outline" size={20} color={colors.ink3} />
            <Txt v="body" style={{ flex: 1 }} testID="reminder-note">{note}</Txt>
          </View>
        </View>
        <View style={{ paddingHorizontal: 20, paddingBottom: 16, gap: 10 }}>
          {/* Full-width, stacked: equal size and alignment on every screen width. */}
          <Button label="Add expense" icon="plus" onPress={addExpense} testID="reminder-add" />
          <Button label="No spending today" icon="check" variant="secondary" onPress={noSpend} testID="reminder-nospend" />
          <Button label="Snooze" icon="alarm-snooze" variant="secondary" onPress={() => { Vibration.cancel(); setLater(true); }} testID="reminder-later" />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <Pressable onPress={close} style={{ flex: 1, backgroundColor: colors.backdrop, justifyContent: 'flex-end' }}>
      <Pressable onPress={() => undefined} style={{ backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 22, paddingBottom: 36 }}>
        <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border2, alignSelf: 'center', marginBottom: 16 }} />
        <Row gap={12} center={false}>
          <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="bell-ring-outline" size={24} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="h2">{later ? 'Remind me later' : 'Did you spend anything today?'}</Txt>
            <Txt v="small" color={colors.ink2} style={{ marginTop: 3 }}>{later ? 'Pick another time today. Reminders never carry over to tomorrow.' : `${formatDateLong(now)} · ${note}`}</Txt>
          </View>
        </Row>
        <View style={{ height: 18 }} />
        {!later ? (
          <>
            <View style={{ gap: 10 }}>
              <Button label="Add expense" icon="plus" onPress={addExpense} testID="reminder-add" />
              <Button label="No spending today" icon="check" variant="secondary" onPress={noSpend} testID="reminder-nospend" />
              <Button label="Remind me later" icon="clock-outline" variant="secondary" onPress={() => setLater(true)} testID="reminder-later" />
            </View>
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {options.map((o) => (
                <Pressable key={o.label} disabled={o.disabled} onPress={() => pick(o.at)} testID={`snooze-${o.label}`} style={{ width: '31.5%', paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border, opacity: o.disabled ? 0.4 : 1 }}>
                  <Txt v="small" style={{ fontWeight: '700', textDecorationLine: o.disabled ? 'line-through' : 'none' }}>{o.label}</Txt>
                </Pressable>
              ))}
            </View>
            {options.every((o) => o.disabled) ? <Txt v="muted" style={{ marginTop: 12 }}>No more slots before your quiet hours ({settings.quietFromHour === 24 ? 'midnight' : `${settings.quietFromHour % 12 || 12} PM`}). The reminder resets tomorrow.</Txt> : null}
            <Row gap={10} style={{ marginTop: 14 }}>
              <Button label="Back" variant="ghost" onPress={() => setLater(false)} style={{ flex: 1 }} />
              <Button label="Dismiss for today" variant="secondary" onPress={dismiss} style={{ flex: 1 }} testID="reminder-dismiss" />
            </Row>
          </>
        )}
      </Pressable>
    </Pressable>
  );
}

/** A bell that shakes and pulses, like a ringing alarm. */
function RingingBell({ color, soft }: { color: string; soft: string }) {
  const [shake] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    const s = Animated.loop(
      Animated.sequence([
        ...[1, -1, 1, -1, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 90, easing: Easing.linear, useNativeDriver })),
        Animated.delay(600),
      ]),
    );
    const p = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver }));
    s.start();
    p.start();
    return () => { s.stop(); p.stop(); };
  }, [shake, pulse]);
  const rotate = shake.interpolate({ inputRange: [-1, 1], outputRange: ['-14deg', '14deg'] });
  return (
    <View style={{ width: 150, height: 150, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: 150, height: 150, borderRadius: 75, backgroundColor: soft, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.25] }) }] }} />
      <View style={{ width: 104, height: 104, borderRadius: 52, backgroundColor: soft, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={{ transform: [{ rotate }] }}>
          <Icon name="bell-ring" size={52} color={color} />
        </Animated.View>
      </View>
    </View>
  );
}
