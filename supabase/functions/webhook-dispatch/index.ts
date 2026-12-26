import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

async function hmacSign(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const body = await req.json()
    // Supabase DB webhook on `applications` sends { type, table, record, old_record }.
    // The body is only a hint: everything sent out is re-read from the database.
    if (!body.record?.id || body.old_record?.status === body.record.status) {
      return new Response('ok', { headers: corsHeaders })
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    const { data: app } = await supabase
      .from('applications')
      .select('id, tracking_number, external_reference, api_key_id, status, updated_at')
      .eq('id', body.record.id)
      .single()

    // Only partner bookings are announced, and only to the partner that made them.
    if (!app?.api_key_id) return new Response('ok', { headers: corsHeaders })
    const applicationId = app.id

    // No patient details or results here — the partner fetches those with its key.
    const payload = {
      event: 'booking.updated',
      tracking_number: app.tracking_number,
      external_reference: app.external_reference,
      status: app.status,
      occurred_at: app.updated_at,
    }

    const payloadStr = JSON.stringify(payload)

    const { data: endpoints } = await supabase
      .from('webhook_endpoints')
      .select('id, url, secret')
      .eq('is_active', true)
      .eq('api_key_id', app.api_key_id)

    if (!endpoints?.length) return new Response('ok', { headers: corsHeaders })

    await Promise.all(endpoints.map(async (ep) => {
      // Insert delivery row
      const { data: delivery } = await supabase
        .from('webhook_deliveries')
        .insert({ webhook_endpoint_id: ep.id, application_id: applicationId, payload, status: 'pending', attempt_count: 0,
          dedupe_key: `${ep.id}:${app.id}:${app.status}:${app.updated_at}` })
        .select('id')
        .single()

      if (!delivery) return // already announced (dedupe_key)

      const signature = await hmacSign(payloadStr, ep.secret)

      try {
        const res = await fetch(ep.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Oscar-Signature': `sha256=${signature}`,
            'X-Oscar-Event': payload.event,
            'X-Delivery-Id': delivery.id,
          },
          body: payloadStr,
          signal: AbortSignal.timeout(10000),
        })

        await supabase.from('webhook_deliveries').update({
          status: res.ok ? 'success' : 'failed',
          http_status_code: res.status,
          attempt_count: 1,
          next_retry_at: res.ok ? null : new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        }).eq('id', delivery.id)

      } catch {
        await supabase.from('webhook_deliveries').update({
          status: 'failed',
          attempt_count: 1,
          next_retry_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        }).eq('id', delivery.id)
      }
    }))

    return new Response('ok', { headers: corsHeaders })

  } catch (err) {
    console.error('webhook-dispatch error:', err)
    return new Response('error', { status: 500, headers: corsHeaders })
  }
})
