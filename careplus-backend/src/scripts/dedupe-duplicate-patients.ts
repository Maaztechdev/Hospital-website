import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");
const databaseUrl = process.env.DATABASE_URL;

if (process.env.NODE_ENV === "production") {
  throw new Error("Patient deduplication is disabled in production.");
}

if (!databaseUrl || !["localhost", "127.0.0.1", "::1"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("Patient deduplication is restricted to a local database.");
}

async function main() {
  const summary = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout = '120s'`;
    await tx.$executeRaw`
      CREATE TEMP TABLE patient_cnic_dedupe_map ON COMMIT DROP AS
      WITH ranked AS (
        SELECT
          id,
          first_value(id) OVER (
            PARTITION BY regexp_replace(cnic, '[^0-9]', '', 'g')
            ORDER BY created_at DESC, id DESC
          ) AS retained_id,
          row_number() OVER (
            PARTITION BY regexp_replace(cnic, '[^0-9]', '', 'g')
            ORDER BY created_at DESC, id DESC
          ) AS duplicate_rank
        FROM patients
        WHERE deleted_at IS NULL
          AND cnic IS NOT NULL
          AND length(regexp_replace(cnic, '[^0-9]', '', 'g')) > 0
      )
      SELECT id AS duplicate_id, retained_id
      FROM ranked
      WHERE duplicate_rank > 1
    `;

    const [countRow] = await tx.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS count FROM patient_cnic_dedupe_map
    `;
    const duplicatePatients = countRow.count;
    if (!apply || duplicatePatients === 0) {
      return { duplicatePatients, deletedPatients: 0 };
    }

    await tx.$executeRaw`
      CREATE TEMP TABLE lab_account_dedupe_map ON COMMIT DROP AS
      WITH candidates AS (
        SELECT
          account.id AS source_account_id,
          patient_map.retained_id,
          first_value(account.id) OVER (
            PARTITION BY patient_map.retained_id
            ORDER BY (account.patient_id = patient_map.retained_id) DESC, account.created_at DESC, account.id DESC
          ) AS retained_account_id,
          account.type,
          account.party_type
        FROM patient_cnic_dedupe_map patient_map
        JOIN lab_ledger_accounts account
          ON account.patient_id = patient_map.duplicate_id OR account.patient_id = patient_map.retained_id
      )
      SELECT source_account_id, retained_account_id, retained_id
      FROM candidates
      WHERE source_account_id <> retained_account_id
    `;
    await tx.$executeRaw`
      CREATE TEMP TABLE pharmacy_account_dedupe_map ON COMMIT DROP AS
      WITH candidates AS (
        SELECT
          account.id AS source_account_id,
          patient_map.retained_id,
          first_value(account.id) OVER (
            PARTITION BY patient_map.retained_id
            ORDER BY (account.patient_id = patient_map.retained_id) DESC, account.created_at DESC, account.id DESC
          ) AS retained_account_id,
          account.type
        FROM patient_cnic_dedupe_map patient_map
        JOIN pharmacy_ledger_accounts account
          ON account.patient_id = patient_map.duplicate_id OR account.patient_id = patient_map.retained_id
      )
      SELECT source_account_id, retained_account_id, retained_id
      FROM candidates
      WHERE source_account_id <> retained_account_id
    `;

    const [incompatibleAccounts] = await tx.$queryRaw<Array<{ count: number }>>`
      SELECT
        (
          SELECT COUNT(*)::int
          FROM lab_account_dedupe_map account_map
          JOIN lab_ledger_accounts source ON source.id = account_map.source_account_id
          JOIN lab_ledger_accounts retained ON retained.id = account_map.retained_account_id
          WHERE source.type <> retained.type OR source.party_type <> retained.party_type
        ) +
        (
          SELECT COUNT(*)::int
          FROM pharmacy_account_dedupe_map account_map
          JOIN pharmacy_ledger_accounts source ON source.id = account_map.source_account_id
          JOIN pharmacy_ledger_accounts retained ON retained.id = account_map.retained_account_id
          WHERE source.type <> retained.type
        ) AS count
    `;
    if (incompatibleAccounts.count > 0) {
      throw new Error("Duplicate patients have incompatible ledger accounts; no changes were committed.");
    }

    const counts = {
      duplicatePatients,
      deletedPatients: 0,
      appointments: await tx.$executeRaw`
        UPDATE appointments child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `,
      consultations: await tx.$executeRaw`
        UPDATE consultations child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `,
      prescriptions: await tx.$executeRaw`
        UPDATE prescriptions child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `,
      labOrders: await tx.$executeRaw`
        UPDATE lab_orders child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `,
      ultrasoundReports: await tx.$executeRaw`
        UPDATE ultrasound_reports child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `,
      ultrasoundOrders: await tx.$executeRaw`
        UPDATE ultrasound_orders child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `,
      invoices: await tx.$executeRaw`
        UPDATE invoices child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `,
      admissions: await tx.$executeRaw`
        UPDATE admissions child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `,
      surgeries: await tx.$executeRaw`
        UPDATE surgeries child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `,
      patientLedgerEntries: await tx.$executeRaw`
        UPDATE patient_ledger_entries child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `,
      patientVitals: 0,
    };
    const [vitalsTables] = await tx.$queryRaw<Array<{ camelCase: boolean; snakeCase: boolean }>>`
      SELECT
        to_regclass('public."PatientVitals"') IS NOT NULL AS "camelCase",
        to_regclass('public.patient_vitals') IS NOT NULL AS "snakeCase"
    `;
    if (vitalsTables.camelCase) {
      counts.patientVitals += await tx.$executeRaw`
        UPDATE "PatientVitals" child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `;
    }
    if (vitalsTables.snakeCase) {
      counts.patientVitals += await tx.$executeRaw`
        UPDATE patient_vitals child SET patient_id = patient_map.retained_id
        FROM patient_cnic_dedupe_map patient_map
        WHERE child.patient_id = patient_map.duplicate_id
      `;
    }

    await tx.$executeRaw`
      UPDATE lab_orders child
      SET referring_clinic_account_id = account_map.retained_account_id
      FROM lab_account_dedupe_map account_map
      WHERE child.referring_clinic_account_id = account_map.source_account_id
    `;
    await tx.$executeRaw`
      UPDATE lab_ledger_entries child
      SET account_id = account_map.retained_account_id
      FROM lab_account_dedupe_map account_map
      WHERE child.account_id = account_map.source_account_id
    `;
    await tx.$executeRaw`
      DELETE FROM lab_ledger_accounts source
      USING lab_account_dedupe_map account_map
      WHERE source.id = account_map.source_account_id
    `;
    await tx.$executeRaw`
      UPDATE lab_ledger_accounts account
      SET patient_id = patient_map.retained_id, updated_at = NOW()
      FROM patient_cnic_dedupe_map patient_map
      WHERE account.patient_id = patient_map.duplicate_id
    `;
    await tx.$executeRaw`
      WITH balances AS (
        SELECT
          entry.id,
          SUM(entry.amount) OVER (
            PARTITION BY entry.account_id
            ORDER BY entry.created_at, entry.id
            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
          ) AS balance_after
        FROM lab_ledger_entries entry
        JOIN lab_ledger_accounts account ON account.id = entry.account_id
        WHERE account.patient_id IN (SELECT retained_id FROM patient_cnic_dedupe_map)
      )
      UPDATE lab_ledger_entries entry
      SET balance_after = balances.balance_after
      FROM balances
      WHERE entry.id = balances.id
    `;

    await tx.$executeRaw`
      UPDATE pharmacy_ledger_entries child
      SET account_id = account_map.retained_account_id
      FROM pharmacy_account_dedupe_map account_map
      WHERE child.account_id = account_map.source_account_id
    `;
    await tx.$executeRaw`
      DELETE FROM pharmacy_ledger_accounts source
      USING pharmacy_account_dedupe_map account_map
      WHERE source.id = account_map.source_account_id
    `;
    await tx.$executeRaw`
      UPDATE pharmacy_ledger_accounts account
      SET patient_id = patient_map.retained_id, updated_at = NOW()
      FROM patient_cnic_dedupe_map patient_map
      WHERE account.patient_id = patient_map.duplicate_id
    `;
    await tx.$executeRaw`
      WITH balances AS (
        SELECT
          entry.id,
          SUM(entry.amount) OVER (
            PARTITION BY entry.account_id
            ORDER BY entry.created_at, entry.id
            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
          ) AS balance_after
        FROM pharmacy_ledger_entries entry
        JOIN pharmacy_ledger_accounts account ON account.id = entry.account_id
        WHERE account.patient_id IN (SELECT retained_id FROM patient_cnic_dedupe_map)
      )
      UPDATE pharmacy_ledger_entries entry
      SET balance_after = balances.balance_after
      FROM balances
      WHERE entry.id = balances.id
    `;

    await tx.$executeRaw`
      UPDATE patients child
      SET merged_into_patient_id = patient_map.retained_id
      FROM patient_cnic_dedupe_map patient_map
      WHERE child.merged_into_patient_id = patient_map.duplicate_id
    `;
    counts.deletedPatients = await tx.$executeRaw`
      DELETE FROM patients duplicate
      USING patient_cnic_dedupe_map patient_map
      WHERE duplicate.id = patient_map.duplicate_id
    `;
    return counts;
  }, { maxWait: 10_000, timeout: 120_000 });

  console.info(JSON.stringify({
    mode: apply ? "applied" : "dry-run",
    ...summary,
  }));
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Patient deduplication failed.");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
