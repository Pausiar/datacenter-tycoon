import { SIM_CONSTANTS } from './contracts';
import type { GameState, NotificationItem, NotificationSeverity } from './types';

export interface NotificationInput {
  severity: NotificationSeverity;
  type: NotificationItem['type'];
  code: string;
  params?: Record<string, string | number>;
}

export function pushNotification(state: GameState, input: NotificationInput): GameState {
  const notification: NotificationItem = {
    id: `notif_${state.nextIds.notification}`,
    day: state.clock.day,
    tickInDay: state.clock.tickInDay,
    severity: input.severity,
    type: input.type,
    code: input.code,
    params: input.params,
    read: false,
  };

  const notifications = [notification, ...state.notifications].slice(
    0,
    SIM_CONSTANTS.MAX_NOTIFICATIONS,
  );

  return {
    ...state,
    notifications,
    nextIds: {
      ...state.nextIds,
      notification: state.nextIds.notification + 1,
    },
  };
}

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
