import { query, withTransaction, type QueryResultRow } from "./db";
import { walletLocked } from "./daily-quest";
import { awardAmount, canSpend } from "./rules";
import { getSettings } from "./settings";
import { localDate, monthKey } from "./time";

type LedgerRow = QueryResultRow & {
  kind: string;
  amount_paise: number;
  month_key: string;
};

export type Balance = {
  monthKey: string;
  capPaise: number;
  earnedPaise: number;
  spentPaise: number;
  rolloverPaise: number;
  availablePaise: number;
  savedPaise: number;
  remainingCapPaise: number;
};

export async function getBalance(tz: string, date = localDate(tz)): Promise<Balance> {
  const settings = await getSettings();
  const month = monthKey(date);
  const rows = await query<LedgerRow>(
    "select kind, amount_paise, month_key from ledger where month_key <= $1 order by created_at asc",
    [month],
  );

  let rollover = 0;
  const months = [...new Set(rows.map((row) => row.month_key))].sort();
  for (const key of months) {
    if (key >= month) break;
    const earned = sum(rows, key, "earn") + sum(rows, key, "rollover");
    const spent = sum(rows, key, "spend");
    const available = Math.max(0, rollover + earned - spent);
    rollover = settings.rolloverEnabled ? available : 0;
  }

  const earned = sum(rows, month, "earn");
  const spent = sum(rows, month, "spend");
  const available = Math.max(0, rollover + earned - spent);
  return {
    monthKey: month,
    capPaise: settings.monthlyCapPaise,
    earnedPaise: earned,
    spentPaise: spent,
    rolloverPaise: rollover,
    availablePaise: available,
    savedPaise: available,
    remainingCapPaise: Math.max(0, settings.monthlyCapPaise - earned),
  };
}

function sum(rows: LedgerRow[], month: string, kind: string) {
  return rows
    .filter((row) => row.month_key === month && row.kind === kind)
    .reduce((total, row) => total + Number(row.amount_paise), 0);
}

export async function awardEarning(input: {
  tz: string;
  ruleKey: string;
  sourceType: string;
  sourceId: string;
  description: string;
  localDate?: string;
}) {
  const settings = await getSettings();
  const date = input.localDate ?? localDate(input.tz);
  const month = monthKey(date);

  return withTransaction(async (q) => {
    const existing = await q(
      "select id from ledger where kind = 'earn' and source_type = $1 and source_id = $2",
      [input.sourceType, input.sourceId],
    );
    if (existing.length > 0) {
      return { awarded: false, reason: "duplicate", amountPaise: 0 };
    }

    const rules = await q<{ amount_paise: number; xp: number; active: boolean; label: string }>(
      "select amount_paise, xp, active, label from earning_rules where key = $1",
      [input.ruleKey],
    );
    const rule = rules[0];
    if (!rule || !rule.active) return { awarded: false, reason: "inactive", amountPaise: 0 };

    const earnedRows = await q<{ total: string }>(
      "select coalesce(sum(amount_paise),0)::text as total from ledger where kind = 'earn' and month_key = $1",
      [month],
    );
    const earned = Number(earnedRows[0]?.total ?? 0);
    const amount = awardAmount(Number(rule.amount_paise), earned, settings.monthlyCapPaise);
    if (amount <= 0) return { awarded: false, reason: "cap", amountPaise: 0 };

    await q(
      `insert into ledger (kind, amount_paise, category, description, source_type, source_id, local_date, month_key)
       values ('earn', $1, $2, $3, $4, $5, $6, $7)`,
      [amount, input.ruleKey, input.description || rule.label, input.sourceType, input.sourceId, date, month],
    );

    if (rule.xp > 0) {
      await q(
        `insert into xp_events (amount, reason, source_type, source_id, local_date)
         values ($1, $2, $3, $4, $5)
         on conflict do nothing`,
        [rule.xp, rule.label, input.sourceType, input.sourceId, date],
      );
    }

    await q("insert into audit_logs (action, detail) values ('earn', $1::jsonb)", [
      JSON.stringify({ rule: input.ruleKey, amount, sourceId: input.sourceId }),
    ]);

    return { awarded: true, reason: "ok", amountPaise: amount, xp: rule.xp };
  });
}

export async function recordExpense(input: {
  tz: string;
  amountPaise: number;
  category: string;
  description: string;
  essential: boolean;
}) {
  const date = localDate(input.tz);
  const balance = await getBalance(input.tz, date);
  const decision = canSpend(balance.availablePaise, input.amountPaise, input.essential);
  if (!decision.ok) {
    throw Object.assign(new Error(decision.message), { status: 400 });
  }
  if (!input.essential && (await walletLocked())) {
    throw Object.assign(
      new Error("Penalty Zone is active. Finish the recovery quest before spending earned rewards. Essential food, medicine, and necessities can still be logged."),
      { status: 400 },
    );
  }

  await query(
    `insert into ledger (kind, amount_paise, category, description, local_date, month_key, essential)
     values ('spend', $1, $2, $3, $4, $5, $6)`,
    [input.amountPaise, input.category, input.description, date, monthKey(date), input.essential],
  );
  await query("insert into audit_logs (action, detail) values ('spend', $1::jsonb)", [
    JSON.stringify(input),
  ]);
  return getBalance(input.tz, date);
}

export async function ledgerList(limit = 80) {
  return query(
    `select id, kind, amount_paise, category, description, local_date, essential, created_at
     from ledger order by created_at desc limit $1`,
    [limit],
  );
}
