import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

const VALID_ROLES = ['admin', 'finance', 'front_desk', 'lab_scientist', 'doctor']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  try {
    // ── Auth: verify caller is an active admin ───────────────────────────────
    const authHeader = req.headers.get('Authorization') ?? ''
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    )
    const { data: { user: caller } } = await userClient.auth.getUser()
    if (!caller) return json({ error: 'Unauthorized' }, 401)

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    const { data: callerProfile } = await admin
      .from('user_profiles')
      .select('role')
      .eq('id', caller.id)
      .single()

    if (callerProfile?.role !== 'admin') return json({ error: 'Forbidden: admin role required' }, 403)

    // ── Dispatch action ──────────────────────────────────────────────────────
    const body = await req.json()
    const { action } = body

    // ── list ─────────────────────────────────────────────────────────────────
    if (action === 'list') {
      const { data: authUsers, error: authErr } = await admin.auth.admin.listUsers({ perPage: 1000 })
      if (authErr) return json({ error: authErr.message }, 500)

      const { data: profiles } = await admin.from('user_profiles').select('*')
      const profileMap = Object.fromEntries((profiles ?? []).map((p: Record<string, unknown>) => [p.id, p]))

      const users = authUsers.users.map(u => ({
        id: u.id,
        email: u.email,
        last_sign_in_at: u.last_sign_in_at,
        created_at: u.created_at,
        ...(profileMap[u.id] ?? {}),
      }))

      return json({ users })
    }

    // ── create ────────────────────────────────────────────────────────────────
    if (action === 'create') {
      const { email, password, full_name, role, phone } = body
      if (!email || !password || !full_name || !role)
        return json({ error: 'email, password, full_name and role are required' }, 400)
      if (password.length < 6)
        return json({ error: 'Password must be at least 6 characters' }, 400)
      if (!VALID_ROLES.includes(role))
        return json({ error: `role must be one of: ${VALID_ROLES.join(', ')}` }, 400)

      const { data: newUser, error: createErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,   // skip confirmation email entirely
      })
      if (createErr) return json({ error: createErr.message }, 400)

      const { error: profileErr } = await admin.from('user_profiles').insert({
        id: newUser.user.id,
        full_name,
        role,
        phone: phone || null,
      })
      if (profileErr) {
        await admin.auth.admin.deleteUser(newUser.user.id)
        return json({ error: profileErr.message }, 500)
      }

      return json({ user_id: newUser.user.id }, 201)
    }

    // ── delete ────────────────────────────────────────────────────────────────
    if (action === 'delete') {
      const { user_id } = body
      if (!user_id) return json({ error: 'user_id required' }, 400)
      if (user_id === caller.id) return json({ error: 'You cannot delete your own account' }, 400)

      const { error } = await admin.auth.admin.deleteUser(user_id)
      if (error) return json({ error: error.message }, 400)
      return json({ deleted: true })
    }

    // ── update_password ───────────────────────────────────────────────────────
    if (action === 'update_password') {
      const { user_id, password } = body
      if (!user_id || !password) return json({ error: 'user_id and password required' }, 400)
      if (password.length < 6) return json({ error: 'Password must be at least 6 characters' }, 400)

      const { error } = await admin.auth.admin.updateUserById(user_id, { password })
      if (error) return json({ error: error.message }, 400)
      return json({ updated: true })
    }

    // ── update_profile ────────────────────────────────────────────────────────
    if (action === 'update_profile') {
      const { user_id, full_name, role, phone } = body
      if (!user_id) return json({ error: 'user_id required' }, 400)
      if (role && !VALID_ROLES.includes(role))
        return json({ error: `role must be one of: ${VALID_ROLES.join(', ')}` }, 400)

      const patch: Record<string, unknown> = {}
      if (full_name !== undefined) patch.full_name = full_name
      if (role !== undefined) patch.role = role
      if (phone !== undefined) patch.phone = phone || null

      const { error } = await admin.from('user_profiles').update(patch).eq('id', user_id)
      if (error) return json({ error: error.message }, 400)
      return json({ updated: true })
    }

    // ── toggle_active ─────────────────────────────────────────────────────────
    if (action === 'toggle_active') {
      const { user_id, is_active } = body
      if (!user_id || is_active === undefined) return json({ error: 'user_id and is_active required' }, 400)
      if (user_id === caller.id) return json({ error: 'You cannot deactivate your own account' }, 400)

      const { error } = await admin.from('user_profiles').update({ is_active }).eq('id', user_id)
      if (error) return json({ error: error.message }, 400)
      return json({ updated: true })
    }

    // ── get_reset_link ────────────────────────────────────────────────────────
    if (action === 'get_reset_link') {
      const { email, redirect_to } = body
      if (!email) return json({ error: 'email required' }, 400)

      const { data, error } = await admin.auth.admin.generateLink({
        type: 'recovery',
        email,
        options: { redirectTo: redirect_to || Deno.env.get('SITE_URL') || '' },
      })
      if (error) return json({ error: error.message }, 400)

      return json({ link: (data as { properties?: { action_link?: string } }).properties?.action_link })
    }

    return json({ error: `Unknown action: ${action}` }, 400)

  } catch (err) {
    console.error('manage-users error:', err)
    return json({ error: 'Internal server error' }, 500)
  }
})
