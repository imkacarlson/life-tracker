import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from 'jsr:@supabase/supabase-js@2'

import { extractAnthropicText } from '../_shared/anthropicText.ts'
import {
  buildDaily,
  buildTrackerContext,
  parseDateResolutions,
} from '../_shared/dailyHelpers.ts'

const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') || '*'
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const MODEL = 'claude-sonnet-5-5'

// Returns '' if Claude can't be reached or answers with an error. The task list
// is built from the tracker's dates either way, so that only costs nicer wording.
async function askClaude(system: string, userMessage: string): Promise<string> {
  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': Deno.env.get('ANTHROPIC_API_KEY') ?? '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        // Thinking and the answer share this limit. At 4096 a long think cut the
        // JSON off mid-answer, so leave plenty of room.
        max_tokens: 16000,
        output_config: { effort: 'low' },
        system,
        messages: [{ role: 'user', content: userMessage }],
      }),
      // Supabase stops the function at 150 seconds. Give up before that.
      signal: AbortSignal.timeout(100_000),
    })
    const data = await response.json()
    if (!response.ok) {
      console.error('Claude API error:', JSON.stringify(data))
      return ''
    }
    return extractAnthropicText(data)
  } catch (err) {
    console.error('Claude API request failed:', err)
    return ''
  }
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    return jsonResponse({ error: 'Not authenticated' }, 401)
  }

  const supabaseClient = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    { global: { headers: { Authorization: authHeader } } },
  )

  const { data: { user }, error: authError } = await supabaseClient.auth.getUser()
  if (authError || !user) {
    return jsonResponse({ error: 'Invalid token' }, 401)
  }

  try {
    const { trackerPages, today, dayOfWeek } = await req.json()
    if (!Array.isArray(trackerPages) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
      return jsonResponse({ error: 'Bad request' }, 400)
    }

    const { markdown, cidToBlockId, cidToText, candidates, highlightedCids } =
      buildTrackerContext(trackerPages, today)

    // Only bail out when there is genuinely nothing to reason about. Everything
    // else — including "nothing is due" — is the model's call now.
    if (!markdown.trim()) {
      return jsonResponse({
        asap: [],
        fyi: [],
        warning: null,
      })
    }

    const systemPrompt = `You are a structured-data extractor for a daily planner. Today is ${today} (${dayOfWeek}).

A deterministic parser already decides WHICH items make today's list, from highlighted MM/DD
dates in the tracker. You do NOT decide what belongs on the list. You have exactly three narrow
jobs, all strictly additive: (1) resolve a due date's YEAR when it is stated in plain language,
(2) phrase each candidate as a clean one-liner from its section/parent context, and (3) flag a
highlighted line that clearly encodes a due date the parser MISSED (e.g. a typo).

You are given the user's ENTIRE tracker as lightweight markdown. Every linkable line ends with a
stable anchor like ⟦c12⟧. Highlighted text is written as [like this]. You also get CANDIDATES:
the lines the parser already matched ("cid | raw MM/DD | line text").

Output ONLY this JSON object, no other text:
{"resolutions":[{"cid":"c1","iso_date":"2027-04-15"|null,"task":"short one-liner"}],"flagged":[{"cid":"c9","iso_date":"2026-03-15","task":"short one-liner"}]}

resolutions — one entry per CANDIDATE cid:
- "iso_date": set a full ISO date ONLY when the line states the year in some form (slash digits,
  written digits, or plain language like "two years out" / "next spring"). Otherwise use null.
  Only the YEAR you provide is used; the parser keeps the month/day. Do not guess a year that
  isn't stated — use null.
- "task": phrase it like an entry on a daily agenda — brief and glanceable, with the section
  carried in so it stands on its own (e.g. "Wedding: Book photographer"). Use the section
  heading and parent/sibling bullets for that context. Keep it actionable, not a full sentence.

flagged — ONLY highlighted lines that clearly encode a due date the parser missed (e.g. a
mistyped date like 4//15, 4/l5, 41/5) and are NOT already in CANDIDATES:
- Reference the line by its ⟦cid⟧ anchor (cid without brackets).
- Give your best-guess "iso_date" (full ISO date) and a "task" one-liner.
- NEVER flag a non-highlighted line. NEVER duplicate a candidate. If nothing qualifies, return [].

Respond with ONLY the JSON object.`

    const candidateLines = candidates.map(
      (candidate) =>
        `${candidate.cid} | "${candidate.dateText}" | ${cidToText.get(candidate.cid) ?? ''}`,
    )

    const userMessage = [
      `TODAY: ${today}`,
      `DAY_OF_WEEK: ${dayOfWeek}`,
      '',
      'TRACKER_MARKDOWN:',
      markdown,
      '',
      'CANDIDATES:',
      candidateLines.length ? candidateLines.join('\n') : '(none)',
    ].join('\n')

    const parsed = parseDateResolutions(await askClaude(systemPrompt, userMessage))

    // The deterministic candidates decide the list; the AI only resolves a
    // plain-language year, phrases each task, and can additively flag a
    // highlighted date the parser couldn't read. The list stands even if the AI
    // call or parse fails.
    const { asap, fyi, feedback } = buildDaily(
      candidates,
      parsed,
      cidToBlockId,
      cidToText,
      highlightedCids,
      today,
    )

    const warnings = [...feedback]
    if (parsed.format !== 'resolved') {
      warnings.push('The AI didn\u2019t answer, so these tasks are worded as they are in your tracker.')
    }

    return jsonResponse({ asap, fyi, warning: warnings.length ? warnings.join('\n') : null })
  } catch (err) {
    console.error('generate-daily error:', err)
    return jsonResponse({ error: 'Internal error processing daily generation request.' }, 500)
  }
})
