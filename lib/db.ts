import { AsyncLocalStorage } from "node:async_hooks"
import { Pool, type PoolClient } from "pg"
import { initializeSchema } from "@/lib/schema"

/**
 * Tiny Postgres client.
 *
 *   const rows = await sql`SELECT * FROM things WHERE id = ${id}`
 *   const rows = await sql.query("SELECT * FROM things WHERE id = $1", [id])
 *   await sql.transaction(async (tx) => { await tx`UPDATE ...`; await tx`INSERT ...` })
 *
 * Values are always sent as bind parameters, never concatenated into the SQL text.
 * The schema in lib/schema.ts is created (idempotently) before the first query runs.
 */

type Tagged = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>

let pool: Pool | null = null
let initPromise: Promise<void> | null = null
// Marks queries issued by the schema initializer itself, so they run instead of waiting on themselves.
const initContext = new AsyncLocalStorage<boolean>()

function getPool(): Pool {
  if (pool) return pool
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.")
  pool = new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX || 10),
    ssl: /sslmode=require/.test(connectionString) ? { rejectUnauthorized: false } : undefined,
  })
  return pool
}

async function ensureInitialized(): Promise<void> {
  if (initContext.getStore()) return
  if (!initPromise) {
    initPromise = initContext.run(true, () => initializeSchema()).catch((e) => {
      console.error("[db] schema init failed:", e)
      initPromise = null // retry on the next request
      throw e
    })
  }
  return initPromise
}

function toQuery(strings: TemplateStringsArray, values: unknown[]) {
  let text = strings[0]
  for (let i = 0; i < values.length; i++) text += `$${i + 1}` + strings[i + 1]
  return { text, params: values }
}

async function run(executor: Pool | PoolClient, strings: TemplateStringsArray, values: unknown[]) {
  await ensureInitialized()
  const { text, params } = toQuery(strings, values)
  const result = await executor.query(text, params as any[])
  return result.rows
}

export const sql = Object.assign(
  ((strings: TemplateStringsArray, ...values: unknown[]) => run(getPool(), strings, values)) as Tagged,
  {
    query: async (text: string, params?: unknown[]): Promise<any[]> => {
      await ensureInitialized()
      const result = await getPool().query(text, params as any[])
      return result.rows
    },
    transaction: async <T>(callback: (tx: Tagged) => Promise<T>): Promise<T> => {
      await ensureInitialized()
      const client = await getPool().connect()
      const tx: Tagged = (strings, ...values) => run(client, strings, values)
      try {
        await client.query("BEGIN")
        const result = await callback(tx)
        await client.query("COMMIT")
        return result
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {})
        throw err
      } finally {
        client.release()
      }
    },
  },
)

/** For tests and scripts: close the pool so the process can exit. */
export async function closeDb(): Promise<void> {
  if (pool) await pool.end()
  pool = null
  initPromise = null
}
