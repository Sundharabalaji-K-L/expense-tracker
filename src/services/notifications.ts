import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { hasExpenseOnDay } from '@/domain/analytics';
import { dayKey } from '@/domain/dates';
import { alarmFollowUps, isAlarmMode, isResolvedToday, nextReminderDates, reminderNote, type ReminderContext } from '@/domain/reminders';
import { useStore } from '@/store/useStore';

export const REMINDER_CATEGORY = 'dailyreminder';
export const CHANNEL_REMINDERS = 'reminders';
export const CHANNEL_BUDGETS = 'budgets';
/** Alarm-style reminders. Android fixes a channel's sound/importance at creation, so this is a separate channel. */
export const CHANNEL_ALARM = 'reminder-alarm';
/** Bundled via the expo-notifications config plugin `sounds` option (needs a dev/production build). */
export const ALARM_SOUND = 'alarm.wav';
export const ACTION_ADD = 'add';
export const ACTION_NO_SPEND = 'nospend';
export const ACTION_LATER = 'later';

const isNative = Platform.OS === 'ios' || Platform.OS === 'android';
/** Expo Go lacks some native notification modules (e.g. Android channels); a dev/production build has them all. */
export const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
/** Custom channels are only available outside Expo Go. */
const channelsSupported = isNative && Platform.OS === 'android' && !isExpoGo;
let initialised = false;
/** True while the in-app reminder/alarm screen is open, so a new ring doesn't stack another copy. */
let reminderScreenOpen = false;
export const setReminderScreenOpen = (open: boolean) => { reminderScreenOpen = open; };
export const isReminderScreenOpen = () => reminderScreenOpen;

function warn(step: string, e: unknown): void {
  console.warn(`[notifications] ${step} failed: ${(e as Error)?.message ?? e}`);
}

export async function initNotifications(): Promise<void> {
  if (!isNative || initialised) return;
  initialised = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
    });
  } catch (e) {
    warn('setNotificationHandler', e);
  }
  if (channelsSupported) {
    try {
      // AndroidImportance is a re-exported enum; the import plugin cannot see it through `export *`.
      // eslint-disable-next-line import/namespace
      const importance = Notifications.AndroidImportance.HIGH;
      await Notifications.setNotificationChannelAsync(CHANNEL_REMINDERS, { name: 'Daily expense reminders', importance, vibrationPattern: [0, 250, 250, 250], lightColor: '#2563eb' });
      await Notifications.setNotificationChannelAsync(CHANNEL_BUDGETS, { name: 'Budget alerts', importance, lightColor: '#e03e3e' });
      /* eslint-disable import/namespace -- re-exported enums, see above */
      await Notifications.setNotificationChannelAsync(CHANNEL_ALARM, {
        name: 'Expense reminder alarm',
        description: 'Rings like an alarm until you log your spending or snooze it.',
        importance: Notifications.AndroidImportance.MAX,
        sound: ALARM_SOUND,
        audioAttributes: { usage: Notifications.AndroidAudioUsage.ALARM, contentType: Notifications.AndroidAudioContentType.SONIFICATION },
        bypassDnd: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        enableVibrate: true,
        vibrationPattern: [0, 800, 400, 800, 400, 800, 400, 800],
        lightColor: '#2563eb',
      });
      /* eslint-enable import/namespace */
    } catch (e) {
      warn('setNotificationChannelAsync', e);
    }
  }
  try {
    await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY, [
      { identifier: ACTION_ADD, buttonTitle: 'Add expense', options: { opensAppToForeground: true } },
      { identifier: ACTION_NO_SPEND, buttonTitle: 'No spending today', options: { opensAppToForeground: false } },
      { identifier: ACTION_LATER, buttonTitle: 'Remind me later', options: { opensAppToForeground: true } },
    ]);
  } catch (e) {
    warn('setNotificationCategoryAsync', e);
  }
}

/** Channel fields are only attached when custom channels exist; otherwise the default channel is used. */
function channel(id: string): { channelId?: string } {
  return channelsSupported ? { channelId: id } : {};
}

export async function ensurePermission(): Promise<boolean> {
  if (!isNative) return false;
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const req = await Notifications.requestPermissionsAsync();
    return req.granted;
  } catch (e) {
    warn('permissions', e);
    return false;
  }
}

export function buildReminderContext(now = new Date()): ReminderContext {
  const s = useStore.getState();
  return { now, settings: s.settings.reminder, state: s.reminder, hasExpenseToday: hasExpenseOnDay(s.transactions, dayKey(now)) };
}

/**
 * Asks Android for exact-alarm access (opens system settings) so alarm reminders ring on time.
 * Returns true when granted, or on platforms where it is not needed.
 */
export async function ensureExactAlarmPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const current = await Notifications.getExactAlarmPermissionsAsync();
    if (current.granted) return true;
    const req = await Notifications.requestExactAlarmPermissionsAsync();
    return req.granted;
  } catch (e) {
    warn('exact alarm permission', e);
    return false;
  }
}

/** Removes reminder notifications still showing (alarm ones can't be swiped away). */
async function dismissPresentedReminders(): Promise<void> {
  const shown = await Notifications.getPresentedNotificationsAsync();
  await Promise.all(shown.filter((n) => n.request.content.data?.kind === 'reminder').map((n) => Notifications.dismissNotificationAsync(n.request.identifier)));
}

/**
 * Re-plans the OS reminders: cancels every pending reminder and schedules one-shot notifications for
 * the next few days, skipping today when it is already resolved (expense added / no-spend confirmed).
 */
export async function syncReminderSchedule(now = new Date()): Promise<number> {
  if (!isNative) return 0;
  try {
    await initNotifications();
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(pending.filter((p) => p.content.data?.kind === 'reminder').map((p) => Notifications.cancelScheduledNotificationAsync(p.identifier)));
    const ctx = buildReminderContext(now);
    // Once today is handled (expense logged, no-spend confirmed or snoozed), stop a ringing alarm.
    if (isResolvedToday(ctx) || ctx.state.snoozeUntil) await dismissPresentedReminders().catch((e) => warn('dismiss', e));
    const dates = nextReminderDates(ctx, 7);
    if (dates.length === 0) return 0;
    if (!(await ensurePermission())) return 0;
    const alarm = isAlarmMode(ctx.settings);
    const body = reminderNote(ctx.settings);
    const ch = channel(alarm ? CHANNEL_ALARM : CHANNEL_REMINDERS);
    let count = 0;
    for (const date of dates) {
      for (const at of [date, ...alarmFollowUps(date, ctx.settings)]) {
        const followUp = at !== date;
        await Notifications.scheduleNotificationAsync({
          content: {
            title: followUp ? '⏰ Still waiting: did you spend anything today?' : '⏰ Did you spend anything today?',
            body,
            categoryIdentifier: REMINDER_CATEGORY,
            data: { kind: 'reminder', day: dayKey(at), alarm },
            ...(alarm
              ? { sound: ALARM_SOUND, sticky: true, autoDismiss: false, priority: 'max', interruptionLevel: 'timeSensitive' as const, vibrate: [0, 800, 400, 800] }
              : { sound: true }),
            ...ch,
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, ...(alarm ? { delivery: 'alarmClock' as const } : {}), ...ch },
        });
        count++;
      }
    }
    return count;
  } catch (e) {
    warn('syncReminderSchedule', e);
    return 0;
  }
}

/** Rings one reminder `seconds` from now using the current alarm/note settings, to try it out. */
export async function sendTestReminder(seconds = 10): Promise<boolean> {
  if (!isNative) return false;
  try {
    await initNotifications();
    if (!(await ensurePermission())) return false;
    const r = useStore.getState().settings.reminder;
    const alarm = isAlarmMode(r);
    const ch = channel(alarm ? CHANNEL_ALARM : CHANNEL_REMINDERS);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: '⏰ Did you spend anything today?',
        body: reminderNote(r),
        categoryIdentifier: REMINDER_CATEGORY,
        data: { kind: 'reminder', test: true, alarm },
        ...(alarm ? { sound: ALARM_SOUND, sticky: true, autoDismiss: false, priority: 'max', interruptionLevel: 'timeSensitive' as const } : { sound: true }),
        ...ch,
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(Date.now() + seconds * 1000), ...ch },
    });
    return true;
  } catch (e) {
    warn('sendTestReminder', e);
    return false;
  }
}

export async function sendBudgetAlert(title: string, body: string): Promise<void> {
  if (!isNative) return;
  try {
    await initNotifications();
    if (!(await ensurePermission())) return;
    await Notifications.scheduleNotificationAsync({
      content: { title, body, data: { kind: 'budget' }, sound: true, ...channel(CHANNEL_BUDGETS) },
      trigger: null,
    });
  } catch (e) {
    warn('sendBudgetAlert', e);
  }
}

export type ReminderAction = 'add' | 'nospend' | 'later' | 'open';

/** Maps a notification response to an app-level action. Pure so it can be unit tested. */
export function classifyResponse(response: { actionIdentifier: string; notification: { request: { content: { data?: Record<string, unknown> | null } } } }): ReminderAction | null {
  const data = response.notification.request.content.data ?? {};
  if (data.kind !== 'reminder') return null;
  switch (response.actionIdentifier) {
    case ACTION_ADD: return 'add';
    case ACTION_NO_SPEND: return 'nospend';
    case ACTION_LATER: return 'later';
    default: return 'open';
  }
}

/** Fires when a reminder arrives while the app is open, so the in-app alarm screen can take over. */
export function addReminderReceivedListener(handler: () => void): () => void {
  if (!isNative) return () => undefined;
  try {
    const sub = Notifications.addNotificationReceivedListener((n) => {
      if (n.request.content.data?.kind === 'reminder') handler();
    });
    return () => sub.remove();
  } catch (e) {
    warn('addNotificationReceivedListener', e);
    return () => undefined;
  }
}

export function addResponseListener(handler: (action: ReminderAction) => void): () => void {
  if (!isNative) return () => undefined;
  try {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const action = classifyResponse(response);
      if (action) handler(action);
    });
    return () => sub.remove();
  } catch (e) {
    warn('addNotificationResponseReceivedListener', e);
    return () => undefined;
  }
}
