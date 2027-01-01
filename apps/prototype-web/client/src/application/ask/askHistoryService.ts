/**
 * Ask Micro local history service (owner supplement §10.2-7-2, 2026-11-22 —
 * WS-251/DOC-041): the application-layer wrapper around the local ask-history
 * storage port. The page never touches the storage layer directly (the
 * module-boundary rule R5) — this service is its only door.
 *
 * The governance rules live at the storage boundary itself (both adapters):
 * TEXT ONLY (no raw audio anywhere), at most 21 days (purged on every read
 * and save), bounded entries, ephemeral (outside the influential snapshot),
 * device-local (never sent to the server).
 *
 * ح7 (order «Ask Micro screen» 31/12/2026 — DOC-079/WS-277): every entry is
 * scoped to the signed-in account (the same marker the app keeps as «last
 * signed-in account»), so a second account on the same phone never sees the
 * first one's conversations; the entry optionally carries the answer parts and
 * the figure requests (for hidden amounts and «refresh the answer»); and the
 * list can delete one entry or all of the account's entries.
 *
 * R11 W1b-3/D-12 (OD-TIME): the current moment crosses through the injected
 * clock port only — no ambient Date.now()/new Date() in the application
 * layer; the epoch millis of the entry derive from an explicit parse of the
 * injected moment.
 */
import type { AskFigureRequest } from "@micro-domain/ask/index.js";
import type { AskHistoryAnswerPart, AskHistoryEntry, PrototypeLocalStore } from "@/storage/local/types";
import { systemClock, type Clock } from "@/application/time/clock";
import { ASK_HISTORY_ANSWER_MAX_CHARS, ASK_HISTORY_QUESTION_MAX_CHARS } from "@/storage/local/askHistory";

export type { AskHistoryAnswerPart, AskHistoryEntry };

/** The storage seam this service owns — the writes ride the guarded verbs at the boundary. */
export type AskHistoryServiceStore = Pick<
  PrototypeLocalStore,
  "listAskHistory" | "saveAskHistoryEntry" | "deleteAskHistoryEntry" | "clearAskHistory"
>;

/** What one exchange records: the question, the joined answer, and optionally its parts and figure requests. */
export interface AskHistoryRecord {
  question: string;
  answer: string;
  answers?: AskHistoryAnswerPart[];
  requests?: AskFigureRequest[];
}

/** The history door the ask screen uses (injected; the screen logic never touches storage). */
export interface AskHistoryPort {
  /** The account's conversations, newest first, within the 21-day cap. */
  loadHistory(account: string): Promise<AskHistoryEntry[]>;
  recordExchange(record: AskHistoryRecord, account: string): Promise<AskHistoryEntry | null>;
  /** Deletes one of the account's own entries; false when it is not theirs or storage failed. */
  deleteEntry(id: string, account: string): Promise<boolean>;
  /** Deletes every conversation of the account. */
  clearAll(account: string): Promise<boolean>;
}

/* Bounded parts per entry (defense in depth at the boundary of the record). */
export const ASK_HISTORY_MAX_PARTS = 6;
export const ASK_HISTORY_MAX_REQUESTS = 12;

/** A fresh history id — derived from the explicit asked-at moment (no ambient clock). */
function askHistoryId(askedAt: number): string {
  return `ask-${askedAt}-${Math.random().toString(36).slice(2)}`;
}

export class AskHistoryService implements AskHistoryPort {
  constructor(
    private readonly store: AskHistoryServiceStore,
    private readonly now: Clock = systemClock,
  ) {}

  /** The account's conversations, newest first — always within the 21-day cap. */
  async loadHistory(account: string): Promise<AskHistoryEntry[]> {
    const result = await this.store.listAskHistory(Date.parse(this.now()), account);
    return result.ok ? [...result.value] : [];
  }

  /** Record one served exchange (text only); null on a storage failure. */
  async recordExchange(record: AskHistoryRecord, account: string): Promise<AskHistoryEntry | null> {
    const askedAt = Date.parse(this.now());
    const entry: AskHistoryEntry = {
      id: askHistoryId(askedAt),
      askedAt,
      account,
      question: record.question.slice(0, ASK_HISTORY_QUESTION_MAX_CHARS),
      answer: record.answer.slice(0, ASK_HISTORY_ANSWER_MAX_CHARS),
      ...(record.answers && record.answers.length > 0
        ? { answers: record.answers.slice(0, ASK_HISTORY_MAX_PARTS) }
        : {}),
      ...(record.requests && record.requests.length > 0
        ? { requests: record.requests.slice(0, ASK_HISTORY_MAX_REQUESTS) }
        : {}),
    };
    const result = await this.store.saveAskHistoryEntry(entry, askedAt);
    return result.ok ? result.value : null;
  }

  async deleteEntry(id: string, account: string): Promise<boolean> {
    /* Only one's own entry: the id must be among the account's conversations. */
    if (!(await this.loadHistory(account)).some(entry => entry.id === id)) return false;
    const result = await this.store.deleteAskHistoryEntry(id);
    return result.ok;
  }

  async clearAll(account: string): Promise<boolean> {
    const result = await this.store.clearAskHistory(account);
    return result.ok;
  }
}
