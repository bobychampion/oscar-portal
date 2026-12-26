import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { authenticatePartner, corsHeaders, json, loadPartnerBooking } from '../_shared/partner.ts'

// GET /v1-results/<tracking_number> — completed results for the calling
// partner's own booking. A key cannot read anyone else's patients.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )
    const partner = await authenticatePartner(req, supabase)
    if (!partner) return json({ error: 'Missing or invalid API key' }, 401)

    const tracking_number = new URL(req.url).pathname.split('/').pop()?.toUpperCase() ?? ''
    if (!tracking_number.startsWith('OSC-')) return json({ error: 'Tracking number required in URL path' }, 400)

    const booking = await loadPartnerBooking(supabase, partner.id, { tracking_number }, true)
    if (!booking) return json({ error: 'Not found' }, 404)
    if (booking.status !== 'complete') return json({ error: 'Results not yet available', status: booking.status }, 404)
    return json(booking)
  } catch (err) {
    console.error('v1-results error:', err)
    return json({ error: 'Internal server error' }, 500)
  }
})
