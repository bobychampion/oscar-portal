// Shared by the partner (API key) endpoints.
// deno-lint-ignore-file no-explicit-any

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

// Keys are random 24-hex-char tokens stored as SHA-256 by generate-api-key, so
// the hash is itself the lookup value. (Prefixes are for display only.)
export async function authenticatePartner(req: Request, supabase: any): Promise<{ id: string } | null> {
  const rawKey = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!rawKey.startsWith('osc_')) return null

  const { data: key, error } = await supabase
    .from('api_keys')
    .select('id')
    .eq('key_hash', await sha256(rawKey))
    .eq('is_active', true)
    .maybeSingle()
  if (error) throw error
  if (!key) return null

  await supabase.from('api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id)
  return key
}

const one = (v: any) => (Array.isArray(v) ? v[0] : v) ?? null

export interface BookingFilter {
  id?: string
  tracking_number?: string
  external_reference?: string
}

// Loads one booking owned by this partner. Another partner's booking is
// indistinguishable from one that does not exist.
export async function loadPartnerBooking(
  supabase: any, apiKeyId: string, filter: BookingFilter, includeResults: boolean,
): Promise<Record<string, unknown> | null> {
  let query = supabase
    .from('applications')
    .select(`
      id, tracking_number, external_reference, full_name, status, created_at, updated_at,
      pickup_locations(name, address, city, state),
      application_tests(test_types(id, name))
    `)
    .eq('api_key_id', apiKeyId)
  for (const [column, value] of Object.entries(filter)) query = query.eq(column, value)

  const { data: app, error } = await query.maybeSingle()
  if (error) throw error
  if (!app) return null

  const { data: orders, error: orderError } = await supabase
    .from('orders')
    .select('id, order_number, status, updated_at, invoices(total, payment_status)')
    .eq('application_id', app.id)
    .neq('status', 'cancelled')
    .limit(1)
  if (orderError) throw orderError
  const order = orders?.[0] ?? null
  const invoice = one(order?.invoices)

  const booking: Record<string, unknown> = {
    tracking_number: app.tracking_number,
    external_reference: app.external_reference,
    status: app.status,
    order_status: order?.status ?? null,
    patient_name: app.full_name,
    pickup_location: one(app.pickup_locations),
    tests: (app.application_tests ?? []).map((t: any) => one(t.test_types)).filter(Boolean),
    invoice: invoice ? { total: Number(invoice.total), payment_status: invoice.payment_status } : null,
    created_at: app.created_at,
    updated_at: app.updated_at,
  }

  if (includeResults && app.status === 'complete' && order) {
    booking.completed_at = order.updated_at
    booking.results = await loadOrderResults(supabase, order.id)
  }
  return booking
}

export async function loadOrderResults(supabase: any, orderId: string) {
  const { data, error } = await supabase
    .from('order_results')
    .select(`
      result_mode, result_data, file_url, status, updated_at,
      test_types!test_type_id(name, specimen_type, test_categories!category_id(name, color))
    `)
    .eq('order_id', orderId)
    .in('status', ['submitted', 'verified']) // drafts stay internal
  if (error) throw error

  return Promise.all((data ?? []).map(async (r: any) => {
    let fileUrl: string | null = null
    if (r.file_url) {
      const { data: signed } = await supabase.storage.from('lab-results').createSignedUrl(r.file_url, 60 * 60)
      fileUrl = signed?.signedUrl ?? null
    }
    const test = one(r.test_types)
    const category = one(test?.test_categories)
    return {
      test_name: test?.name ?? 'Unknown',
      category_name: category?.name ?? 'Other',
      color: category?.color ?? '#374151',
      specimen_type: test?.specimen_type ?? null,
      result_mode: r.result_mode,
      result_data: r.result_data,
      file_url: fileUrl,
      has_file: !!r.file_url,
      status: r.status,
      reported_at: r.updated_at,
    }
  }))
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// Returns a message describing the first problem, or null when valid.
export function validateBooking(b: any, now = new Date()): string | null {
  if (!b || typeof b !== 'object') return 'A JSON body is required'
  for (const f of ['external_reference', 'full_name', 'email', 'phone', 'date_of_birth', 'gender', 'city', 'state', 'pickup_location_id']) {
    if (typeof b[f] !== 'string' || !b[f].trim()) return `${f} is required`
    if (b[f].length > 200) return `${f} is too long`
  }
  if (b.address != null && (typeof b.address !== 'string' || b.address.length > 300)) return 'address is not valid'
  if (!EMAIL_RE.test(b.email)) return 'email is not valid'
  if (!['male', 'female', 'other'].includes(b.gender)) return 'gender must be male, female or other'
  if (!UUID_RE.test(b.pickup_location_id)) return 'pickup_location_id is not valid'

  const dob = new Date(`${b.date_of_birth}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date_of_birth) || Number.isNaN(dob.getTime())
    || dob.toISOString().slice(0, 10) !== b.date_of_birth || dob > now || dob.getUTCFullYear() < 1900) {
    return 'date_of_birth is not valid'
  }
  if (!Array.isArray(b.test_type_ids) || b.test_type_ids.length < 1 || b.test_type_ids.length > 30
    || !b.test_type_ids.every((id: unknown) => typeof id === 'string' && UUID_RE.test(id))) {
    return 'test_type_ids must list 1 to 30 tests'
  }
  return null
}
