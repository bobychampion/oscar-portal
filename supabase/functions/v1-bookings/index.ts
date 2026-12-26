import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { authenticatePartner, corsHeaders, json, loadPartnerBooking, validateBooking } from '../_shared/partner.ts'

// Partner bookings API (API key required).
//   GET  /v1-bookings/catalog            active tests, prices, collection points
//   POST /v1-bookings                    create (idempotent on external_reference)
//   GET  /v1-bookings?reference=<ref>    look up by the partner's own reference
//   GET  /v1-bookings/<tracking_number>  status; add ?include=results for results
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )
    const partner = await authenticatePartner(req, supabase)
    if (!partner) return json({ error: 'Missing or invalid API key' }, 401)

    const url = new URL(req.url)
    const path = url.pathname.split('/v1-bookings')[1]?.replace(/^\/|\/$/g, '') ?? ''

    if (req.method === 'POST' && path === '') {
      const body = await req.json().catch(() => null)
      const problem = validateBooking(body)
      if (problem) return json({ error: problem }, 400)

      const { data: id, error } = await supabase.rpc('create_partner_booking', {
        p_api_key_id: partner.id, p_booking: body,
      })
      if (error) {
        if (error.code === '22023') return json({ error: error.message }, 400)
        throw error
      }
      return json(await loadPartnerBooking(supabase, partner.id, { id }, false), 201)
    }

    if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405)

    if (path === 'catalog') return json(await loadCatalog(supabase))

    const reference = url.searchParams.get('reference')
    if (!path && !reference) return json({ error: 'A tracking number or reference is required' }, 400)

    const booking = await loadPartnerBooking(
      supabase, partner.id,
      path ? { tracking_number: decodeURIComponent(path).toUpperCase() } : { external_reference: reference! },
      url.searchParams.get('include') === 'results',
    )
    return booking ? json(booking) : json({ error: 'Booking not found' }, 404)
  } catch (err) {
    console.error('v1-bookings error:', err)
    return json({ error: 'Internal server error' }, 500)
  }
})

// deno-lint-ignore no-explicit-any
async function loadCatalog(supabase: any) {
  const [types, prices, locations] = await Promise.all([
    supabase.from('test_types').select('id, name, description, test_categories!category_id(name)').eq('is_active', true).order('name'),
    supabase.from('test_prices').select('test_type_id, amount').eq('price_type', 'walk_in').eq('is_active', true),
    supabase.from('pickup_locations').select('id, name, address, city, state').eq('is_active', true).order('state').order('name'),
  ])
  for (const r of [types, prices, locations]) if (r.error) throw r.error

  // deno-lint-ignore no-explicit-any
  const priceOf = new Map((prices.data as any[]).map(p => [p.test_type_id, Number(p.amount)]))
  return {
    currency: 'NGN',
    // deno-lint-ignore no-explicit-any
    tests: (types.data as any[]).map(({ test_categories: c, ...t }) => ({
      ...t,
      category: (Array.isArray(c) ? c[0] : c)?.name ?? 'Other',
      price: priceOf.get(t.id) ?? null,
    })),
    pickup_locations: locations.data,
  }
}
