import type { CSSProperties } from 'react';
import type { SimplePriority, SimpleStateType } from '@/lib/api/endpoints/simpleDashboard';

// The board columns. Each workspace has its own states (Pitch, Inbox, To-Do, In
// progress, Completed, ...); the board groups them by the kind of state they are, so
// projects from Agency and Technologies line up. Canceled projects are left off the
// board. A new project starts in Pitch.
export type BoardColumn = 'pitch' | 'todo' | 'progress' | 'done';

export const BOARD_COLUMNS: { key: BoardColumn; color: string; states: SimpleStateType[] }[] = [
  { key: 'pitch', color: '#a855f7', states: ['pitch'] },
  { key: 'todo', color: '#6b7280', states: ['backlog', 'unstarted'] },
  { key: 'progress', color: '#3b82f6', states: ['started'] },
  { key: 'done', color: '#22c55e', states: ['completed'] },
];

export function boardColumnOf(state: SimpleStateType): BoardColumn | null {
  return BOARD_COLUMNS.find((c) => c.states.includes(state))?.key ?? null;
}

export const PRIORITIES: (SimplePriority | 'none')[] = ['none', 'low', 'medium', 'high', 'urgent'];

// The priority tag colors, from the --priority-* variables in globals.css (see
// DESIGN.md). They are CSS variables rather than Tailwind tokens there.
export function priorityStyle(priority: string | null): CSSProperties | undefined {
  if (!priority || priority === 'none') return undefined;
  const color = `var(--priority-${priority})`;
  return { color, background: `color-mix(in oklch, ${color} 15%, transparent)` };
}

// A YYYY-MM-DD calendar day as a local date, so it is never shifted a day by the
// viewer's timezone.
export function dayToDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function todayDay(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function isOverdue(dueDate: string | null, state: SimpleStateType): boolean {
  return dueDate != null && state !== 'completed' && state !== 'canceled' && dueDate < todayDay();
}
