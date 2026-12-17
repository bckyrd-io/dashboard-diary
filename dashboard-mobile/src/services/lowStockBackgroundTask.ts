import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';
import { requestLocalNotificationPermissions, sendLocalNotification } from './notifications';

const TASK_NAME = 'dashboard-low-stock-check';
const MINIMUM_INTERVAL_MINUTES = 15;

export interface StockItem {
  id: number;
  name: string;
  quantity: number;
  reorderThreshold?: number | null;
}

/** True when an item is out of stock or at/below its configured reorder threshold. */
export function isLowStockItem(
  quantity: number,
  reorderThreshold: number | null | undefined
): boolean {
  const qty = Number(quantity);
  if (qty <= 0) return true;
  if (reorderThreshold !== null && reorderThreshold !== undefined) {
    return qty <= Number(reorderThreshold);
  }
  return false;
}

/**
 * Deliver an immediate Expo local notification for a low-stock or out-of-stock item.
 * Works directly from in-memory item data (no network call or threshold requirement
 * when the requested cart quantity exceeds available stock).
 */
export async function notifyLowStockForItem(
  item: StockItem,
  opts?: { requestedExceedsStock?: boolean; remainingAfterCart?: number }
): Promise<boolean> {
  const qty = Number(item.quantity);
  const threshold = item.reorderThreshold;
  const remainingAfterCart = opts?.remainingAfterCart;
  const lowAfterCart =
    remainingAfterCart !== undefined &&
    threshold !== null &&
    threshold !== undefined &&
    remainingAfterCart <= Number(threshold);

  let title: string;
  let body: string;

  if (qty <= 0) {
    title = 'Out of Stock Alert';
    body = `"${item.name}" is out of stock (0 remaining).`;
  } else if (opts?.requestedExceedsStock) {
    title = 'Low Stock Alert';
    body = `Only ${qty} of "${item.name}" remaining in stock.`;
  } else if (isLowStockItem(qty, threshold)) {
    title = 'Low Stock Alert';
    body = `${item.name} is running low (${qty} remaining)`;
  } else if (lowAfterCart && remainingAfterCart !== undefined) {
    title = 'Low Stock Alert';
    body = `${item.name} is running low (${remainingAfterCart} remaining after cart)`;
  } else {
    return false;
  }

  const notificationId = await sendLocalNotification(title, body, {
    type: 'low_stock',
    itemId: item.id,
  });
  return notificationId !== null;
}

/** Check current stock and immediately announce newly-low (or further-depleted) items. */
export async function checkLowStockAndNotify(userId: number): Promise<number> {
  const result = await api.get<{ items: StockItem[] }>('/api/items');
  const lowItems = (result.items ?? []).filter((item) =>
    isLowStockItem(item.quantity, item.reorderThreshold)
  );
  const stateKey = `lowStockActiveState:${userId}`;
  const legacyKey = `lowStockActiveItemIds:${userId}`;
  const [previousStateRaw, legacyRaw] = await Promise.all([
    AsyncStorage.getItem(stateKey),
    AsyncStorage.getItem(legacyKey),
  ]);

  const previouslyNotified: Record<string, number> = previousStateRaw
    ? JSON.parse(previousStateRaw)
    : {};
  const legacyIds = new Set<number>(legacyRaw ? JSON.parse(legacyRaw) : []);
  const nextNotified: Record<string, number> = {};
  let deliveredCount = 0;

  for (const item of lowItems) {
    const itemId = Number(item.id);
    const qty = Number(item.quantity);
    const idKey = String(itemId);
    const prevQty = previouslyNotified[idKey];

    // Skip if already announced at this exact (or lower) quantity; re-notify if stock dropped further.
    const alreadyAnnounced =
      (prevQty !== undefined && qty >= prevQty) ||
      (prevQty === undefined && legacyIds.has(itemId) && qty > 0);

    if (alreadyAnnounced) {
      nextNotified[idKey] = prevQty ?? qty;
      continue;
    }

    const delivered = await notifyLowStockForItem(item);
    // Keep an item unmarked if notification permission or native support is
    // unavailable, so the next foreground/background check can retry it.
    if (delivered) {
      nextNotified[idKey] = qty;
      deliveredCount += 1;
    }
  }

  await AsyncStorage.setItem(stateKey, JSON.stringify(nextNotified));
  return deliveredCount;
}

/** Deliver an immediate local banner when a user tries to add an already-low or capped item. */
export async function notifyLowStockItem(
  itemId: number,
  requestedExceedsStock = false
): Promise<boolean> {
  const result = await api.get<{ items: StockItem[] }>('/api/items');
  const item = (result.items ?? []).find((row) => Number(row.id) === Number(itemId));
  if (!item) return false;
  return notifyLowStockForItem(item, { requestedExceedsStock });
}

// Must be defined at module scope so Expo can invoke it with no React UI mounted.
if (!TaskManager.isTaskDefined(TASK_NAME)) {
  TaskManager.defineTask(TASK_NAME, async () => {
    try {
      const [storedUser, token] = await Promise.all([
        AsyncStorage.getItem('user'),
        AsyncStorage.getItem('authToken'),
      ]);
      if (!storedUser || !token) return BackgroundTask.BackgroundTaskResult.Success;

      const user = JSON.parse(storedUser) as { id?: number };
      if (!user.id) return BackgroundTask.BackgroundTaskResult.Success;

      await checkLowStockAndNotify(user.id);
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch (error) {
      console.warn('Background low-stock check failed:', error);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export async function registerLowStockBackgroundTask(): Promise<boolean> {
  try {
    if (!(await requestLocalNotificationPermissions())) return false;
    if (!(await TaskManager.isAvailableAsync())) return false;
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) {
      return false;
    }
    if (!(await TaskManager.isTaskRegisteredAsync(TASK_NAME))) {
      await BackgroundTask.registerTaskAsync(TASK_NAME, { minimumInterval: MINIMUM_INTERVAL_MINUTES });
    }
    return true;
  } catch (error) {
    // Expo Go/device restrictions should not block the rest of the app.
    console.warn('Background low-stock checks are unavailable:', error);
    return false;
  }
}

export async function unregisterLowStockBackgroundTask(): Promise<void> {
  try {
    if (await TaskManager.isTaskRegisteredAsync(TASK_NAME)) {
      await BackgroundTask.unregisterTaskAsync(TASK_NAME);
    }
  } catch {
    // Best-effort cleanup.
  }
}
