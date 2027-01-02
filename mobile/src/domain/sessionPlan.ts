import { groupLetter } from './exercises';
import type { ISODate } from './dates';
import type { PlannedSession, Prescription, SessionTemplate } from './plan';

import { tr } from '@/i18n';

/**
 * A day's sessions, the way the athlete's paper log has them: a day can hold several 训练课 (a strength session in the
 * morning, track work in the afternoon), each built from a template or written by hand, and inside a session the
 * exercises carry the 环节 letter of the block they belong to — A1, A2, B1 … — because one block usually has more than
 * one exercise.
 *
 * A day with rows in `day_session` trains those; a day without them trains the plan's own session, so nothing changes
 * for an athlete who never arranges a day by hand.
 */

/**
 * One session of a day, or one of the athlete's own templates: what it is called and what is in it. A session of a day
 * that was trained also carries its own session RPE and minutes, so a day of two sessions has two loads (domain/load.ts
 * sessionLoad) and its daily load is their sum.
 */
export type SessionDef = {
  id?: number;
  name: string;
  focus: string;
  items: Prescription[];
  /** Session RPE (0–10) of this session; null until logged. */
  rpe?: number | null;
  /** Minutes this session took; null until logged. */
  minutes?: number | null;
};

/** The block letters a session can use (A–H is past what any session holds). */
export const SESSION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** A1, A2, B1 … for the items that carry a block letter; items without one (a plan's own list) are left unnumbered. */
export function groupLabels(items: Prescription[]): Map<string, string> {
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const p of items) {
    if (!p.group) continue;
    const n = (seen.get(p.group) ?? 0) + 1;
    seen.set(p.group, n);
    out.set(p.code, `${p.group}${n}`);
  }
  return out;
}

/** The letter a newly added exercise gets: a fresh block after the last one used (A, B, C …). */
export function nextGroupLetter(items: Prescription[]): string {
  const used = new Set(items.map((p) => p.group ?? ''));
  for (const letter of SESSION_LETTERS) if (!used.has(letter)) return letter;
  return groupLetter(items.length);
}

/** Moves one exercise into another block, so A1 and A2 sit together. */
export function joinGroup(items: Prescription[], code: string, letter: string): Prescription[] {
  return items.map((p) => (p.code === code ? { ...p, group: letter } : p));
}

/** Why a session can't be saved, or null when it can. */
export function sessionProblem(name: string, items: Prescription[]): string | null {
  if (!name.trim()) return tr('给这节课起个名字');
  if (items.length === 0) return tr('这节课还没有动作，先加一个');
  if (items.some((p) => !(p.sets > 0) || !(p.reps > 0))) return tr('每个动作的组数和次数都要大于 0');
  return null;
}

/** Moves one exercise to another place in the list: the rest keep their order, and a place past either end stops at it. */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || from >= items.length) return items;
  const at = Math.min(items.length - 1, Math.max(0, to));
  if (at === from) return items;
  const out = items.slice();
  const [moved] = out.splice(from, 1);
  out.splice(at, 0, moved);
  return out;
}

/** A template or a saved session as a fresh session for a day: its own copy, block letters filled in where missing. */
export function asDaySession(t: { name: string; focus?: string; items: Prescription[] }): SessionDef {
  const used = new Set<string>();
  const items = t.items.map(({ session: _s, ...p }) => {
    if (p.group) {
      used.add(p.group);
      return p;
    }
    const letter = SESSION_LETTERS.find((l) => !used.has(l)) ?? groupLetter(used.size);
    used.add(letter);
    return { ...p, group: letter };
  });
  return { name: t.name, focus: t.focus ?? '', items };
}

/**
 * The plan's session as a day's session list, for a day with no rows of its own: one session, its items as the plan
 * has them (no block letters, so they read as they always have).
 */
export function planSessionOf(session: SessionTemplate): SessionDef {
  return { name: session.name, focus: session.focus, items: session.items };
}

/** The sessions a day trains: the athlete's own rows when there are any, else the plan's session. */
export function daySessions(planSession: SessionTemplate | null | undefined, rows: SessionDef[]): SessionDef[] {
  if (rows.length > 0) return rows;
  return planSession ? [planSessionOf(planSession)] : [];
}

/**
 * The day's sessions as one plan session, so the readiness and injury rules (domain/plan.ts adjustForReadiness,
 * domain/injury.ts adjustForInjury) can cut sets or drop intense work across all of them at once. Each item keeps the
 * session it came from and its block letter.
 */
export function mergedDaySession(sessions: SessionDef[]): SessionTemplate {
  const items = sessions.flatMap((s) => s.items.map((p) => ({ ...p, session: s.name })));
  return {
    code: 'DAY',
    name: sessions.map((s) => s.name).join(' + '),
    focus: [...new Set(sessions.map((s) => s.focus).filter(Boolean))].join(' / '),
    items,
  };
}

/**
 * The day as the plan sees it: when the athlete arranged the day themselves, its session is their sessions merged;
 * without rows the planned session stands as it is.
 */
export function dayPlanned(planned: PlannedSession, rows: SessionDef[]): PlannedSession {
  if (rows.length === 0) return planned;
  return { ...planned, session: mergedDaySession(rows) };
}

/**
 * A day the plan leaves free (a rest day) but the athlete arranged: their sessions are the day's training, so they
 * can start and log it like any other day.
 */
export function arrangedPlanned(date: ISODate, week: number, rows: SessionDef[]): PlannedSession {
  return { date, week, phase: 'accumulate', session: mergedDaySession(rows) };
}

/**
 * The day to show or train: the plan's own session when there is one (with the athlete's sessions in its place if they
 * arranged the day), or their sessions alone on a rest day, or nothing at all.
 */
export function plannedDayFor(planned: PlannedSession | null, rows: SessionDef[], date: ISODate, week: number): PlannedSession | null {
  if (planned) return dayPlanned(planned, rows);
  return rows.length ? arrangedPlanned(date, week, rows) : null;
}
