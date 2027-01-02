/**
 * M2.4 (Manage v2 phase 2, wave F — spec §14.1, R-11, R-12, R-23, R-25,
 * SRV-03, T55): THE single server-side operation handler every §5 operation
 * goes through from M2.5 on. Shape (task text, binding):
 *
 *   validate input → load state in the transaction → run the domain
 *   function → write operation + entries + postings → commit.
 *
 * Atomic idempotency (SRV-03 — the security-critical core): the request id
 * reservation happens INSIDE the same transaction as the writes, with the
 * `manage_v2_idempotency` UNIQUE (project_id, request_id) constraint doing
 * the arbitration (migration 0019). There is NO idempotency read outside the
 * transaction: a concurrent duplicate loses the INSERT race inside its own
 * transaction and rolls back completely (R-12) — the same request can never
 * apply twice and never half-apply. A failure of ANY step rolls back
 * everything INCLUDING the reservation, so an honest retry re-executes.
 *
 * Why this is NOT the network-layer `idempotency` table (worker/idempotency.ts):
 * that surface is HTTP-shaped (key scoped to a session cookie, response
 * stored AFTER the handler returns — outside the operation's transaction).
 * Manage v2 owns its reservation at the operation boundary (R-25: "every
 * save carries a client-generated request id"), scoped to the PROJECT not
 * the session, committed atomically WITH the operation rows. The route layer
 * (M2.5+) may still wrap with `command()` for transport idempotency; this
 * handler is the source of truth for "applied at most once per (project,
 * request id)".
 *
 * Purity boundary (§14.1): this module contains NO financial calculation.
 * Entries arrive BUILT and VALIDATED from the M2.2 domain builder
 * (buildLedgerEntry — the per-entry §3.8 equation already checked there,
 * INV-10); the handler only persists them. §8 figures are M2.11's read
 * module alone. The client never computes or decides a figure (R-23): it
 * sends intent (the write below) and receives the result.
 *
 * Money is MoneyFils (integer fils, M1.7) end to end — no number decimals,
 * no /100, no *100. Quantities are milli-integers. Dates are Amman local
 * date strings (YYYY-MM-DD) passed by the caller (the domain owns no clock;
 * the operation layer above passes today from worker/clock.ts).
 *
 * Injected-failure test hook: `injectFailureAfterFirstWrite` exists ONLY for
 * the M2.4 acceptance test that proves a mid-transaction failure leaves no
 * operation, no entries and NO reservation behind. It fails the transaction
 * deterministically after the first write, exactly as a real constraint
 * violation or crash would.
 */
import type postgres from "postgres";
import type { BuiltLedgerEntry } from "../../../../../src/domain/manage/ledger/index.js";

/** §3.7 operation kinds (the closed 0018 CHECK enumeration). */
export type ManageOperationKind =
  | "OP-SETUP"
  | "OP-ADD-BOX"
  | "OP-ADD-PRIOR-BALANCE"
  | "OP-SALE-CREATE"
  | "OP-PREPAYMENT"
  | "OP-SALE-DELIVERY-COST"
  | "OP-DELIVER"
  | "OP-CANCEL-SALE"
  | "OP-RETURN"
  | "OP-PRICE-CORRECTION"
  | "OP-UNDO-DELIVERY"
  | "OP-COLLECT"
  | "OP-WRITE-OFF"
  | "OP-PAY"
  | "OP-EXPENSE"
  | "OP-OWNER-DEPOSIT"
  | "OP-OWNER-WITHDRAWAL"
  | "OP-TRANSFER"
  | "OP-MERGE-BOXES"
  | "OP-SPLIT-BOXES"
  | "OP-TRACKER-HIDE"
  | "OP-TRACKER-ADD"
  | "OP-RECONCILE"
  | "OP-RETURN-AFTER-ABSENCE"
  | "OP-CORRECT"
  | "OP-CANCEL-OPERATION";

/** A balance_line the operation creates (§3.6) — its origin_operation_id is
 * the operation this write commits. */
export interface ManageBalanceLineWrite {
  id: string;
  direction: "to_me" | "by_me";
  kind: string;
  originOn: string;
  counterpartyName?: string;
  saleId?: string;
}

/** One §5 operation's write intent: everything the transaction persists. */
export interface ManageOperationWrite {
  projectId: string;
  createdByAccountId: string;
  /** R-25: the client-generated request id; the atomic reservation key. */
  requestId: string;
  kind: ManageOperationKind;
  effectiveOn: string;
  /** §3.7 display amount (fils; null = the row shows no amount, §5.0) — the entries are the financial truth. */
  amountFils: number | null;
  /** §3.7 corrects_operation_id — set on the replacement of a corrected
   * operation (M2.10 OP-CORRECT): the new version of the operation. */
  correctsOperationId?: string;
  counterpartyName?: string;
  boxId?: string;
  saleId?: string;
  /** §3.7 balance_line_id: the balance line the operation acts on or opens. */
  balanceLineId?: string;
  category?: string;
  deliveryCostFils?: number;
  note?: string;
  /** §3.7 payload — operation-specific inputs, persisted verbatim. */
  payload?: unknown;
  /** Balance lines this operation opens (§3.6); origin_operation_id is set
   * by the handler to the committed operation's id. */
  balanceLines?: ManageBalanceLineWrite[];
  /** Entries BUILT AND VALIDATED by the M2.2 domain builder (never raw
   * postings): the §3.8 per-entry equation is already enforced there. A
   * plan whose entries depend on live state fills this array in its
   * `loadState` hook (the handler reads it after the hook). */
  entries: BuiltLedgerEntry[];
  /** The client's validated INTENT — every input the plan was built from
   * and NO server-generated id. It is what the idempotency request hash
   * covers (R-25/T55): a retried request builds a fresh plan whose
   * generated ids (boxes, balance lines…) differ and must still replay, so
   * the hash covers the intent, never the derived entries and lines.
   * Planners set it; without it the whole write minus the request id is
   * hashed (the M2.4 default). */
  intent?: unknown;
}

/** The stored result replayed verbatim on a duplicate request. */
export interface StoredManageOperationResult {
  operationId: string;
  kind: ManageOperationKind;
  effectiveOn: string;
  amountFils: number | null;
  entryIds: string[];
  /** Operation-specific result (M2.6 — e.g. OP-EXPENSE's warnings),
   * computed inside the transaction by the plan's `resultData` hook and
   * stored WITH the response: a replay returns it verbatim. */
  data?: Record<string, unknown>;
}

export type ManageOperationOutcome =
  | { outcome: "applied"; result: StoredManageOperationResult }
  | { outcome: "replay"; result: StoredManageOperationResult }
  | { outcome: "conflict"; reason: string };

/** M2.5+ operation hooks — everything an operation needs INSIDE the
 * handler's single transaction (§14.1 / SRV-03). */
export interface ManageOperationOptions {
  injectFailureAfterFirstWrite?: boolean;
  /**
   * «Load state in the transaction»: runs inside the operation's
   * transaction right after the idempotency reservation is secured, BEFORE
   * any write. The §14.1 shape (validate input → LOAD STATE in the
   * transaction → domain → write) lives here: the operation loads its
   * boxes/lines/sales and makes its domain decision on the consistent
   * snapshot. A rejection thrown here rolls back the reservation too.
   */
  loadState?: (tx: postgres.TransactionSql<Record<string, unknown>>) => Promise<unknown>;
  /**
   * Operation-specific writes (box rows, sale rows, entries that must
   * follow their FK targets…) in the SAME transaction: called after the
   * operation row + balance lines + entries + postings are written — a
   * failure anywhere rolls back everything (R-12). `operationId` is THIS
   * operation's row id (never re-queried) and `entryIds` the ids of the
   * entries already written for it.
   */
  extraWrites?: (context: {
    tx: postgres.TransactionSql<Record<string, unknown>>;
    operationId: string;
    entryIds: string[];
  }) => Promise<void>;
  /**
   * Operation-specific RESULT data (M2.6): called inside the same
   * transaction AFTER every write (standard rows + extraWrites) — the
   * resulting state is visible. What it returns is stored with the
   * idempotent response as `result.data`, so a replayed request (R-25)
   * returns it verbatim. `undefined` stores nothing. Still NO financial
   * calculation here: the plan's hook decides (e.g. a warning); the handler
   * only persists its answer.
   */
  resultData?: (context: {
    tx: postgres.TransactionSql<Record<string, unknown>>;
    operationId: string;
    entryIds: string[];
  }) => Promise<Record<string, unknown> | undefined>;
  /**
   * M2.10 (OP-CORRECT / OP-CANCEL-OPERATION): the correction's SECOND
   * phase — runs inside the same transaction AFTER every standard write is
   * visible (the Q20 reversals of `write.entries` included), so the
   * corrected operation's planner sees the POST-REVERSAL state (T52: the
   * collection's line outstanding restored before the new allocation).
   * The balance lines and entries it returns are written BY THE HANDLER
   * (one ledger writer) and their entry ids join `result.entryIds`. A
   * rejection anywhere rolls back everything including the reversals
   * (R-12).
   */
  revisionEntries?: (context: {
    tx: postgres.TransactionSql<Record<string, unknown>>;
    operationId: string;
    entryIds: string[];
  }) => Promise<{ entries: BuiltLedgerEntry[]; balanceLines?: ManageBalanceLineWrite[] }>;
  /**
   * M3.4 (OP-DELIVER's immediate collection, §5): a SECOND §5 operation in
   * the SAME transaction under the SAME reservation — "created together
   * atomically", two correctable rows (R-28's grouped row is display).
   * The factory runs after every primary write is visible (the remainder
   * line exists), returns the companion's plan (a normal planner plan —
   * M2.8's OP-COLLECT), or undefined for none. The handler then writes the
   * companion's operation row + balance lines + entries (the one ledger
   * writer), runs its extraWrites/resultData, appends its entry ids to the
   * response and nests its summary under result.data.companion. A
   * rejection anywhere rolls back BOTH operations (R-12).
   */
  companion?: (primary: {
    write: ManageOperationWrite;
    operationId: string;
    entryIds: string[];
  }) => Promise<ManageCompanionPlan | undefined>;
  /**
   * س1 (أمر المالك 29/12/2026 — customer-debt-name): the shared debt-name
   * guard — runs INSIDE the transaction AFTER every write of the request
   * including the companion operation (the immediate collection), the last
   * step before the idempotent response is stored. A rejection rolls back
   * everything INCLUDING the reservation, so the same request with the
   * name succeeds afterwards. The handler itself knows nothing about debt
   * or names: the domain's shared guard (src/domain/manage/operations/
   * debtNameGuard.ts) rides the plan through this hook.
   */
  postWriteGuard?: (context: { tx: postgres.TransactionSql<Record<string, unknown>> }) => Promise<void>;
}

/** A companion operation's plan (M3.4) — structurally the planner surface:
 * its loadState runs after the companion's operation row exists? No — the
 * same order as the primary: loadState first, then the row, then its
 * balance lines and entries. */
export interface ManageCompanionPlan {
  write: ManageOperationWrite;
  loadState?: (tx: postgres.TransactionSql<Record<string, unknown>>) => Promise<unknown>;
  extraWrites?: (context: {
    tx: postgres.TransactionSql<Record<string, unknown>>;
    operationId: string;
    entryIds: string[];
  }) => Promise<void>;
  resultData?: (context: {
    tx: postgres.TransactionSql<Record<string, unknown>>;
    operationId: string;
    entryIds: string[];
  }) => Promise<Record<string, unknown> | undefined>;
}

/** A reserved-but-never-stored row older than this is a dead reservation
 * (crashed worker between write and commit — impossible when the reservation
 * is inside the transaction, kept honest for takeover anyway): the next
 * attempt takes it over instead of blocking forever. 5 minutes, the same
 * order as the network layer's RESERVATION_TTL_MS. */
const RESERVATION_TAKEOVER_MS = 5 * 60 * 1000;

const RESERVED_STATUS = 0;

interface ReservationRow {
  request_hash: string;
  response_status: number;
  response_body: string;
  created_at: string | number;
  reserved_at: string | number;
}

/** Operation ids are UUIDs (§3 PK); crypto.randomUUID is available in the
 * worker runtime and in Node ≥ 19 (the test harness). */
function operationUuid(): string {
  return crypto.randomUUID();
}

/** Timestamp parameter: postgres.js sends Date objects through its own
 * serialization only when typed as parameters in certain modes; an ISO
 * string is the unambiguous TIMESTAMPTZ input form. */
function timestamptz(ms: number): string {
  return new Date(ms).toISOString();
}

/** Write one BUILT entry and its postings — the SINGLE ledger writer's
 * insert, shared by the standard phase and the revision phase (M2.10).
 * Returns the entry id. */
async function writeEntry(
  tx: postgres.TransactionSql<Record<string, unknown>>,
  projectId: string,
  operationId: string,
  entry: BuiltLedgerEntry,
  createdAt: string,
): Promise<string> {
  const entryId = operationUuid();
  await tx`
    INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, reverses_entry_id, created_at)
    VALUES (${entryId}, ${projectId}, ${operationId}, ${entry.entryType}, ${entry.effectiveOn},
            ${entry.reversesEntryId ?? null}, ${createdAt})`;
  for (const posting of entry.postings) {
    await tx`
      INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, category, rev_kind, delta_minor)
      VALUES (${operationUuid()}, ${projectId}, ${entryId}, ${posting.account},
              ${posting.refId ?? null}, ${posting.category ?? null}, ${posting.revKind ?? null},
              ${posting.deltaFils})`;
  }
  return entryId;
}

/** Canonical request hash: the request's INTENT — who asks, for which
 * project, which operation with which effective date, and the planner's
 * validated inputs (`write.intent`). A different intent under the same key
 * is the explicit E-IDEMPOTENCY-CONFLICT (SRV-03 §2.5). The plan's entries
 * and balance lines are deliberately NOT hashed: the domain derives them
 * from the intent, and they carry server-generated ids — a retried request
 * plans again with fresh ids and must replay, not conflict. A write without
 * an intent (the M2.4 default) hashes everything but the request id.
 * JSON with sorted keys would be over-engineering here: the intent is
 * built in one place (the planner), so its serialization is stable for
 * identical requests. */
async function requestHashOf(write: ManageOperationWrite): Promise<string> {
  let basis: unknown;
  if (write.intent !== undefined) {
    basis = {
      projectId: write.projectId,
      createdByAccountId: write.createdByAccountId,
      kind: write.kind,
      effectiveOn: write.effectiveOn,
      intent: write.intent,
    };
  } else {
    const { requestId: ignored, ...rest } = write;
    void ignored;
    basis = rest;
  }
  return requestHashOfBasis(basis);
}

/** س3 (أمر المالك 29/12/2026): SHA-256 of a composite action's OWN intent
 * basis (who, which project, which action, the validated inputs — no
 * server-generated ids) — the same reservation-hash discipline the single
 * operations use, for the request-scoped composite handler below. */
export async function requestHashOfBasis(basis: unknown): Promise<string> {
  const serialized = JSON.stringify(basis);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serialized));
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** س3: the reservation verdict of one request id — claimed (this
 * transaction owns it), replay (a completed response verbatim), or
 * conflict (a different body under the same key / an in-flight duplicate /
 * a takeover race). Extracted verbatim from the single-operation path so a
 * composite of several §5 operations shares ONE reservation. */
export type IdempotencyClaim =
  { outcome: "claimed" } | { outcome: "replay"; result: unknown } | { outcome: "conflict"; reason: string };

/** س3: the reservation block (SRV-03), verbatim from the single-operation
 * path — runs INSIDE the caller's transaction after the project-row lock. */
export async function claimIdempotencyReservation(
  tx: postgres.TransactionSql<Record<string, unknown>>,
  projectId: string,
  requestId: string,
  requestHash: string,
  now: number,
): Promise<IdempotencyClaim> {
  // ── Reservation INSIDE the transaction (SRV-03) ─────────────────────
  // INSERT ... ON CONFLICT DO NOTHING + re-read: the winner owns the key
  // and continues in THIS transaction; a live loser gets a definitive
  // answer below. No idempotency read happens outside this transaction.
  const inserted = await tx`
    INSERT INTO manage_v2_idempotency
      (project_id, request_id, request_hash, response_status, response_body, created_at, reserved_at)
    VALUES (${projectId}, ${requestId}, ${requestHash}, ${RESERVED_STATUS}, ${""}, ${now}, ${now})
    ON CONFLICT (project_id, request_id) DO NOTHING
    RETURNING request_hash`;
  if (inserted.length === 0) {
    // Someone holds the key: a completed response (same body → replay the
    // stored result verbatim; different body → explicit conflict), or an
    // in-flight reservation (live → in-progress conflict; dead → takeover).
    const existing = (
      await tx`
      SELECT request_hash, response_status, response_body, created_at, reserved_at
      FROM manage_v2_idempotency
      WHERE project_id = ${projectId} AND request_id = ${requestId}`
    )[0] as ReservationRow | undefined;
    if (existing === undefined) {
      // Raced a concurrent takeover delete/insert — surface the conflict,
      // never a second application.
      return { outcome: "conflict", reason: "idempotency_reservation_race" };
    }
    if (Number(existing.response_status) !== RESERVED_STATUS) {
      if (String(existing.request_hash) !== requestHash) {
        return { outcome: "conflict", reason: "E-IDEMPOTENCY-CONFLICT" };
      }
      return { outcome: "replay", result: JSON.parse(existing.response_body) };
    }
    const reservedAt = Number(existing.reserved_at);
    if (now - reservedAt <= RESERVATION_TAKEOVER_MS) {
      // Live in-flight duplicate. The loser's whole transaction rolls back
      // below (nothing was written by it); an honest retry re-executes.
      return { outcome: "conflict", reason: "idempotency_key_in_progress" };
    }
    // Dead reservation (crashed worker outside this design; kept honest):
    // take it over inside the same transaction.
    const taken = await tx`
      UPDATE manage_v2_idempotency
      SET request_hash = ${requestHash}, reserved_at = ${now}, created_at = ${now},
          response_status = ${RESERVED_STATUS}, response_body = ${""}
      WHERE project_id = ${projectId} AND request_id = ${requestId}
        AND response_status = ${RESERVED_STATUS} AND reserved_at = ${reservedAt}
      RETURNING reserved_at`;
    if (taken.length === 0) {
      return { outcome: "conflict", reason: "idempotency_reservation_race" };
    }
  }
  return { outcome: "claimed" };
}

/** س3: store the response INSIDE the caller's transaction — the reserved
 * row becomes the completed replay body; a rejection before this point
 * rolls back the reservation too. */
export async function storeReservedResponse(
  tx: postgres.TransactionSql<Record<string, unknown>>,
  projectId: string,
  requestId: string,
  body: unknown,
): Promise<void> {
  await tx`
    UPDATE manage_v2_idempotency
    SET response_status = ${200}, response_body = ${JSON.stringify(body)}
    WHERE project_id = ${projectId} AND request_id = ${requestId}
      AND response_status = ${RESERVED_STATUS}`;
}

/** س3: one plan's hooks as handler options — the same mapping every
 * runPlan does, shared so a composite of several plans composes each with
 * its own hooks (loadState/extraWrites/resultData/revisionEntries/companion
 * /postWriteGuard) exactly as a single operation would. */
export function optionsOfPlan(
  plan: import("../../../../../src/domain/manage/operations/support.js").OperationPlan,
): ManageOperationOptions {
  return {
    ...(plan.loadState !== undefined ? { loadState: plan.loadState } : {}),
    ...(plan.extraWrites !== undefined ? { extraWrites: plan.extraWrites } : {}),
    ...(plan.resultData !== undefined ? { resultData: plan.resultData } : {}),
    ...(plan.revisionEntries !== undefined ? { revisionEntries: plan.revisionEntries } : {}),
    ...(plan.companion !== undefined ? { companion: plan.companion } : {}),
    ...(plan.postWriteGuard !== undefined ? { postWriteGuard: plan.postWriteGuard } : {}),
  };
}

/**
 * س3 (أمر المالك 29/12/2026 — customer-debt-name): the standard writes of
 * ONE §5 operation inside the CALLER'S transaction — loadState → operation
 * row → balance lines → entries → extraWrites → revisionEntries →
 * resultData → companion → postWriteGuard. Extracted verbatim from
 * applyManageOperation (which now wraps this with the transaction, the
 * project-row lock and the reservation): a composite action (س3's
 * «حفظ وتم التسليم») composes SEVERAL of these under ONE reservation and
 * ONE request id, each operation its own §3.7 row exactly as the old
 * sequential route wrote them (the ledger stays per-operation). A
 * rejection anywhere rolls back the whole composite (R-12).
 */
export async function applyManageOperationInTx(
  tx: postgres.TransactionSql<Record<string, unknown>>,
  write: ManageOperationWrite,
  options: ManageOperationOptions = {},
): Promise<StoredManageOperationResult> {
  const now = Date.now();

  // ── Load state IN the transaction (§14.1) — after the reservation is
  // secured, before any write. The operation's domain decision runs here
  // on a consistent snapshot; a rejection rolls back the reservation.
  if (options.loadState !== undefined) {
    await options.loadState(tx);
  }

  // ── The operation row (§3.7) ────────────────────────────────────────
  const operationId = operationUuid();
  // The FIRST write inside the transaction after the reservation — the
  // injected-failure hook fails right after it to prove full rollback.
  await tx`
    INSERT INTO operation
      (id, project_id, kind, effective_on, status, corrects_operation_id, box_id, sale_id, balance_line_id, counterparty_name,
       category, amount_minor, delivery_cost_minor, payload, note, created_by_account_id, created_at)
    VALUES (${operationId}, ${write.projectId}, ${write.kind}, ${write.effectiveOn}, ${"active"},
            ${write.correctsOperationId ?? null},
            ${write.boxId ?? null}, ${write.saleId ?? null}, ${write.balanceLineId ?? null},
            ${write.counterpartyName ?? null},
            ${write.category ?? null}, ${write.amountFils}, ${write.deliveryCostFils ?? null},
            ${write.payload === undefined ? null : JSON.stringify(write.payload)},
            ${write.note ?? null}, ${write.createdByAccountId}, ${timestamptz(now)})`;

  if (options.injectFailureAfterFirstWrite === true) {
    throw new Error("M2.4 injected failure after the first write — transaction must roll back");
  }

  // ── Balance lines this operation opens (§3.6) ───────────────────────
  for (const line of write.balanceLines ?? []) {
    await tx`
      INSERT INTO balance_line
        (id, project_id, direction, kind, counterparty_name, origin_on, sale_id, origin_operation_id)
      VALUES (${line.id}, ${write.projectId}, ${line.direction}, ${line.kind},
              ${line.counterpartyName ?? null}, ${line.originOn}, ${line.saleId ?? null}, ${operationId})`;
  }

  // ── Entries + postings (§3.8, append-only inserts) ──────────────────
  const entryIds: string[] = [];
  for (const entry of write.entries) {
    entryIds.push(await writeEntry(tx, write.projectId, operationId, entry, timestamptz(now)));
  }

  // ── Store the response INSIDE the same transaction, then commit ─────
  const result: StoredManageOperationResult = {
    operationId,
    kind: write.kind,
    effectiveOn: write.effectiveOn,
    amountFils: write.amountFils,
    entryIds,
  };
  // Operation-specific writes (box/sale rows…), same transaction (R-12).
  if (options.extraWrites !== undefined) {
    await options.extraWrites({ tx, operationId, entryIds });
  }
  // The correction's second phase (M2.10): the corrected operation's
  // planner runs against the POST-REVERSAL state; the handler stays the
  // single ledger writer and the ids join the result.
  if (options.revisionEntries !== undefined) {
    const revision = await options.revisionEntries({ tx, operationId, entryIds });
    for (const line of revision.balanceLines ?? []) {
      await tx`
        INSERT INTO balance_line
          (id, project_id, direction, kind, counterparty_name, origin_on, sale_id, origin_operation_id)
        VALUES (${line.id}, ${write.projectId}, ${line.direction}, ${line.kind},
                ${line.counterpartyName ?? null}, ${line.originOn}, ${line.saleId ?? null}, ${operationId})`;
    }
    for (const entry of revision.entries) {
      entryIds.push(await writeEntry(tx, write.projectId, operationId, entry, timestamptz(now)));
    }
  }
  // Operation-specific result data (e.g. a warning about the resulting
  // state), decided by the plan now that every write is visible.
  if (options.resultData !== undefined) {
    const data = await options.resultData({ tx, operationId, entryIds });
    if (data !== undefined) result.data = data;
  }
  // The companion operation (M3.4): a SECOND §5 operation in this same
  // transaction — its plan's loadState sees the primary's writes (the
  // fresh remainder line), then its row, balance lines and entries are
  // written by this same single ledger writer, and its summary nests
  // under result.data.companion (the response describes the REQUEST's
  // whole effect; a replay returns it verbatim).
  if (options.companion !== undefined) {
    const companionPlan = await options.companion({ write, operationId, entryIds });
    if (companionPlan !== undefined) {
      if (companionPlan.loadState !== undefined) {
        await companionPlan.loadState(tx);
      }
      const companionId = operationUuid();
      await tx`
        INSERT INTO operation
          (id, project_id, kind, effective_on, status, corrects_operation_id, box_id, sale_id, balance_line_id, counterparty_name,
           category, amount_minor, delivery_cost_minor, payload, note, created_by_account_id, created_at)
        VALUES (${companionId}, ${companionPlan.write.projectId}, ${companionPlan.write.kind},
                ${companionPlan.write.effectiveOn}, ${"active"},
                ${companionPlan.write.correctsOperationId ?? null},
                ${companionPlan.write.boxId ?? null}, ${companionPlan.write.saleId ?? null},
                ${companionPlan.write.balanceLineId ?? null},
                ${companionPlan.write.counterpartyName ?? null},
                ${companionPlan.write.category ?? null}, ${companionPlan.write.amountFils},
                ${companionPlan.write.deliveryCostFils ?? null},
                ${companionPlan.write.payload === undefined ? null : JSON.stringify(companionPlan.write.payload)},
                ${companionPlan.write.note ?? null}, ${companionPlan.write.createdByAccountId}, ${timestamptz(now)})`;
      for (const line of companionPlan.write.balanceLines ?? []) {
        await tx`
          INSERT INTO balance_line
            (id, project_id, direction, kind, counterparty_name, origin_on, sale_id, origin_operation_id)
          VALUES (${line.id}, ${companionPlan.write.projectId}, ${line.direction}, ${line.kind},
                  ${line.counterpartyName ?? null}, ${line.originOn}, ${line.saleId ?? null}, ${companionId})`;
      }
      const companionEntryIds: string[] = [];
      for (const entry of companionPlan.write.entries) {
        companionEntryIds.push(await writeEntry(tx, write.projectId, companionId, entry, timestamptz(now)));
      }
      if (companionPlan.extraWrites !== undefined) {
        await companionPlan.extraWrites({ tx, operationId: companionId, entryIds: companionEntryIds });
      }
      result.entryIds.push(...companionEntryIds);
      let companionData: Record<string, unknown> | undefined;
      if (companionPlan.resultData !== undefined) {
        companionData = await companionPlan.resultData({
          tx,
          operationId: companionId,
          entryIds: companionEntryIds,
        });
      }
      result.data = {
        ...(result.data ?? {}),
        companion: { operationId: companionId, kind: companionPlan.write.kind, ...(companionData ?? {}) },
      };
    }
  }
  // ── س1 (أمر المالك 29/12/2026): الحارس المشترك بعد كل الكتابات
  // — آخر خطوة قبل تخزين الرد؛ رفضُه يرجع المعاملة كلها (والحجز).
  if (options.postWriteGuard !== undefined) {
    await options.postWriteGuard({ tx });
  }
  return result;
}

/**
 * أمر أساس القالب 2/1/2027 (البند 1 — الأثر قبل الحفظ): وحدة العمل الواحدة
 * لكل حفظ — معاملة جديدة من العميل، أو نقطة حفظ (savepoint) حين يكون
 * النداء داخل معاملة أصلاً. المسار الحقيقي يمر من هنا بمعاملة مستقلة كما
 * كان؛ ومسار الأثر يفتح معاملة يُرجِعها كلها، ويشغّل الفعل الحقيقي نفسه
 * داخلها عبر هذه الدالة، فلا يُكتب محرك ثانٍ ولا حساب ثانٍ: الأثر هو
 * نتيجة الفعل نفسه قبل أن تُرجَع المعاملة.
 */
export type ManageSql = postgres.Sql | postgres.TransactionSql<Record<string, unknown>>;

export async function withinTransaction<T>(
  sql: ManageSql,
  fn: (tx: postgres.TransactionSql<Record<string, unknown>>) => Promise<T>,
): Promise<T> {
  const savepoint = (sql as { savepoint?: unknown }).savepoint;
  /* UnwrapPromiseArray<T> في أنواع postgres.js يساوي T هنا (الدالة تعيد
   * Promise<T> لا مصفوفة)، والمحو آمن. */
  if (typeof savepoint === "function") {
    return (sql as postgres.TransactionSql<Record<string, unknown>>).savepoint(fn) as Promise<T>;
  }
  return (sql as postgres.Sql).begin(fn) as Promise<T>;
}

/**
 * Apply one §5 operation atomically. The caller passes a REQUEST-SCOPED
 * postgres client (the production Db shape: one connection per request —
 * workerd forbids cross-request socket reuse); the whole handler runs inside
 * `sql.begin`, one transaction: reservation + operation + balance lines +
 * entries + postings, commit or nothing (R-12).
 */
export async function applyManageOperation(
  sql: ManageSql,
  write: ManageOperationWrite,
  options: ManageOperationOptions = {},
): Promise<ManageOperationOutcome> {
  const requestHash = await requestHashOf(write);
  const now = Date.now();

  return withinTransaction(sql, async tx => {
    // ── M-28 (أمر المرحلة 2-أ): قفل المشروع قبل كل شيء — أول جملة داخل
    // المعاملة، قبل حجز مفتاح التكرار وقبل أي قراءة يُبنى عليها القرار.
    // كل عمليات المشروع تصطف على هذا الصف الواحد: عمليتان متزامنتان
    // باتصالين منفصلين (جهازان/نافذتان) لا تقرآن حالة قديمة بعد الآن —
    // الخاسر ينتظر ثم يعيد القراءة داخل معاملته فيرى أثر الفائز
    // (Q5 فيرفض الدفعة المقدمة بـE-SALE-STATE، وخطّاً مغلقاً فيرفض التحصيل
    // الثاني بـE-NO-OPEN-BALANCE) فلا رصيد سالب ولا دفعة عالقة. FOR NO KEY
    // UPDATE لا FOR UPDATE: لا يمنع بلا داعٍ أي إدراج يشير إلى المشروع.
    // (تعطيل الزر في الواجهة ليس حلاً — الحماية في الخادم.)
    await tx`SELECT 1 FROM project WHERE id = ${write.projectId} FOR NO KEY UPDATE`;

    const claim = await claimIdempotencyReservation(tx, write.projectId, write.requestId, requestHash, now);
    if (claim.outcome === "replay") {
      return { outcome: "replay", result: claim.result as StoredManageOperationResult };
    }
    if (claim.outcome === "conflict") {
      return { outcome: "conflict", reason: claim.reason };
    }

    const result = await applyManageOperationInTx(tx, write, options);
    await storeReservedResponse(tx, write.projectId, write.requestId, result);
    return { outcome: "applied", result };
  });
}
