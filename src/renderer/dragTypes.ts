import type { CalendarEvent } from "../shared/types";

/** A time slot in the visible timeline. */
export interface Slot {
  dayIndex: number;
  minute: number;
}

/** Preview of a bank task being dragged over the timeline. */
export interface SlotPreview extends Slot {
  minutes: number;
  color: string;
  title: string;
}

/** Where a dragged item would land in the Event Bank. */
export interface BankTarget {
  categoryId: string;
  before: string | null;
}

export type TimelineHitTest = (clientX: number, clientY: number) => Slot | null;
export type BankHitTest = (clientX: number, clientY: number) => BankTarget | null;

export interface EventChange {
  event: CalendarEvent;
  start: Date;
  end: Date;
}

export const HOUR_PX = 60;
export const PX_PER_MINUTE = HOUR_PX / 60;
