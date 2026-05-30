import { CartItem } from "../types/database";

/**
 * Calculates when the kitchen should receive an order.
 *
 * fire_at = joined_at + estimated_wait_mins - max(item_prep_time_mins)
 *
 * If the window has already passed, we return NOW so the order fires immediately.
 */
export function calculateFireAt(
  joinedAt: Date,
  estimatedWaitMins: number,
  items: CartItem[]
): Date {
  const maxPrepMins = items.reduce(
    (max, item) => Math.max(max, item.menuItem.prep_time_mins),
    0
  );

  const fireMs =
    joinedAt.getTime() +
    (estimatedWaitMins - maxPrepMins) * 60 * 1000;

  // Never fire in the past
  return new Date(Math.max(fireMs, Date.now()));
}

/** Human-readable countdown string, e.g. "12 min" or "Just now" */
export function formatCountdown(targetDate: Date): string {
  const diffMs = targetDate.getTime() - Date.now();
  if (diffMs <= 0) return "Just now";
  const mins = Math.ceil(diffMs / 60000);
  return `${mins} min`;
}

/** Minutes elapsed since a given date */
export function minutesSince(date: Date): number {
  return Math.floor((Date.now() - date.getTime()) / 60000);
}
