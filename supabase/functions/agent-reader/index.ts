import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { handle } from './handler.ts'
import type { FetchPages } from './handler.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

// No caller-supplied headers, filters or table names reach the database.
const fetchPages: FetchPages = async (hash, operation, id) => {
  const { data, error } = await db.rpc('agent_reader_fetch', {
    p_hash: hash, p_operation: operation, p_page: id,
  })
  if (error) throw error
  return data
}

Deno.serve(req => handle(req, fetchPages))
