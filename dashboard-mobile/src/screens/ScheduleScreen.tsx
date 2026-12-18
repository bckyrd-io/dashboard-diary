import React, { useCallback, useRef, useState, useMemo } from 'react';
import {
  View,
  Text,
  RefreshControl,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Calendar, DateData } from 'react-native-calendars';
import { api } from '../services/api';
import { Card, EmptyState, ScreenHeader } from '../components/ui';
import { Theme } from '../constants/Theme';
import { sendLocalNotification } from '../services/notifications';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import { checkLowStockAndNotify } from '../services/lowStockBackgroundTask';

interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end?: string;
}

interface Notification {
  notificationMessage: string;
}

export default function ScheduleScreen() {
  const { user } = useAuth();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedDate, setSelectedDate] = useState('');
  const [error, setError] = useState('');
  const lastNotified = useRef<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const [schedulesRes, dashRes] = await Promise.all([
        api.get<{ success: boolean; events: CalendarEvent[] }>('/api/schedules'),
        api.get<{ notifications: Notification[] }>('/api/dashboard'),
      ]);
      if (schedulesRes.success) {
        setEvents(
          schedulesRes.events.map((e) => ({
            ...e,
            title: e.title.length > 40 ? `${e.title.substring(0, 40)}...` : e.title,
          }))
        );
      }
      const notifs = dashRes.notifications ?? [];
      setNotifications(notifs);

      // Trigger local device notifications for new schedule alerts instead of
      // a blocking modal. Refetches happen on every focus, so only the newest
      // unseen message is announced (by message text).
      if (notifs.length > 0) {
        const topNotif = notifs[0];
        if (topNotif.notificationMessage && topNotif.notificationMessage !== lastNotified.current) {
          lastNotified.current = topNotif.notificationMessage;
          sendLocalNotification(
            'Scheduled Reminder',
            topNotif.notificationMessage,
            { count: notifs.length }
          );
        }
      }

      // Low-stock alerts use the same Expo local-notification mechanism as
      // schedule reminders. This is intentionally client-side: no extra
      // notification rows or server stock-mutation hooks are needed.
      if (user?.id) {
        try {
          await checkLowStockAndNotify(user.id);
        } catch (stockError) {
          // Stock alerts are supplementary; an items API/storage error must
          // not prevent the schedule calendar and reminders from loading.
          console.warn('Could not check low-stock alerts:', stockError);
        }
      }
      setError('');
    } catch (err: any) {
      setError(err.message ?? 'Failed to load schedule.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  // Refresh whenever the screen regains focus so events created on other
  // screens (Add Event / Add Item) show up without a manual pull.
  useFocusEffect(
    useCallback(() => { fetchData(); }, [fetchData])
  );
  const onRefresh = () => { setRefreshing(true); fetchData(); };

  // Build marked dates from events
  const markedDates = useMemo(() => {
    const marks: Record<string, any> = {};
    events.forEach((e) => {
      const dateStr = e.start.split('T')[0];
      if (!marks[dateStr]) {
        marks[dateStr] = { dots: [], marked: true };
      }
      marks[dateStr].dots.push({ key: e.id, color: Theme.primary });
    });

    // Mark selected date
    if (selectedDate) {
      if (marks[selectedDate]) {
        marks[selectedDate] = { ...marks[selectedDate], selected: true, selectedColor: Theme.primary };
      } else {
        marks[selectedDate] = { selected: true, selectedColor: Theme.primary };
      }
    }

    return marks;
  }, [events, selectedDate]);

  // Events for selected date
  const selectedEvents = useMemo(() => {
    if (!selectedDate) return [];
    return events.filter((e) => e.start.startsWith(selectedDate));
  }, [events, selectedDate]);

  const onDayPress = (day: DateData) => {
    setSelectedDate(day.dateString);
  };

  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Theme.primary} />
        <Text style={styles.loadingText}>Loading schedule...</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={{ paddingBottom: 4 }}>
        <ScreenHeader
          title="Schedule"
        />
      </View>

      {error ? (
        <View style={{ paddingHorizontal: 16, marginBottom: 8 }}>
          <Card style={{ backgroundColor: '#fef2f2', borderColor: '#fecaca' }}>
            <Text style={{ color: Theme.destructive, textAlign: 'center' }}>{error}</Text>
          </Card>
        </View>
      ) : null}

      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Theme.primary} />}
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        {/* Calendar */}
        <Calendar
          markedDates={markedDates}
          onDayPress={onDayPress}
          theme={{
            backgroundColor: Theme.background,
            calendarBackground: Theme.background,
            textSectionTitleColor: Theme.mutedForeground,
            selectedDayBackgroundColor: Theme.primary,
            selectedDayTextColor: '#ffffff',
            todayTextColor: Theme.primary,
            dayTextColor: Theme.foreground,
            textDisabledColor: Theme.gray300,
            dotColor: Theme.primary,
            selectedDotColor: '#ffffff',
            arrowColor: Theme.primary,
            textDayFontWeight: '500',
            textMonthFontWeight: 'bold',
            textDayHeaderFontWeight: '500',
            textDayFontSize: 15,
            textMonthFontSize: 16,
            textDayHeaderFontSize: 13,
          }}
          markingType="multi-dot"
        />

        {/* Events for selected date */}
        <View style={styles.eventsSection}>
          <Text style={styles.eventsTitle}>
            {selectedDate
              ? `Events on ${new Date(selectedDate + 'T00:00:00').toLocaleDateString('en', { month: 'long', day: 'numeric', year: 'numeric' })}`
              : 'Select a date to view events'}
          </Text>

          {selectedEvents.length > 0 ? (
            selectedEvents.map((event) => (
              <Card key={event.id} style={styles.eventCard}>
                <View style={styles.eventRow}>
                  <View style={styles.eventDot} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.eventTitle}>{event.title}</Text>
                    <Text style={styles.eventTime}>
                      {new Date(event.start).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                </View>
              </Card>
            ))
          ) : selectedDate ? (
            <Card style={{ padding: 24, alignItems: 'center' }}>
              <Text style={{ color: Theme.mutedForeground }}>No events on this date</Text>
            </Card>
          ) : (
            <EmptyState message="Tap a date on the calendar to see scheduled events" />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = () => StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.muted },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Theme.muted },
  loadingText: { color: Theme.mutedForeground, marginTop: 12 },
  eventsSection: { paddingHorizontal: 16, paddingTop: 16 },
  eventsTitle: { fontSize: 15, fontWeight: '600', color: Theme.gray700, marginBottom: 12 },
  eventCard: { marginBottom: 8 },
  eventRow: { flexDirection: 'row', alignItems: 'center' },
  eventDot: {
    width: 10, height: 10, borderRadius: 5, backgroundColor: Theme.primary, marginRight: 12,
  },
  eventTitle: { fontWeight: '600', color: Theme.foreground, fontSize: 14 },
  eventTime: { color: Theme.mutedForeground, fontSize: 12, marginTop: 2 },
});
