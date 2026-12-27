import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIGRATION_FILES = [
  "0011_add_cashback_module.sql",
  "0012_pdv_foundation_and_entitlements.sql",
  "0013_add_pdv_core_tables.sql",
  "0014_fix_pin_hash_and_rls_policies.sql",
  "0015_p0_hardening_constraints.sql",
  "0016_p1_rls_and_ledger_hardening.sql",
];

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("Erro: variável DATABASE_URL não definida.");
    process.exit(1);
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
      END $$;
    `);
    console.log("[ci-migrations] Roles anon e authenticated verificadas.");

    const drizzleDir = path.resolve(__dirname, "../drizzle");
    for (const file of MIGRATION_FILES) {
      const filePath = path.join(drizzleDir, file);
      const sqlContent = fs.readFileSync(filePath, "utf8");
      console.log(`[ci-migrations] Aplicando ${file}...`);
      await client.query(sqlContent);
      console.log(`[ci-migrations] OK: ${file}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("[ci-migrations] Falha ao aplicar migrations SQL:", err);
  process.exit(1);
});
