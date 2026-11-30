import { useEffect, useState } from 'react'
import {
  UserPlus, MoreVertical, Edit, Trash2, KeyRound,
  Link2, UserX, UserCheck, ShieldAlert, Copy, Check,
} from 'lucide-react'
import AdminLayout from '../../components/admin/AdminLayout'
import Spinner from '../../components/ui/Spinner'
import { supabase } from '../../lib/supabase'

// ── Types ──────────────────────────────────────────────────────────────────────

interface StaffUser {
  id: string
  email: string
  full_name: string
  role: string
  phone: string | null
  is_active: boolean
  created_at: string
  last_sign_in_at: string | null
}

// ── Constants ──────────────────────────────────────────────────────────────────

const ROLE_OPTIONS = [
  { value: 'admin',         label: 'Administrator' },
  { value: 'finance',       label: 'Finance' },
  { value: 'front_desk',    label: 'Front Desk' },
  { value: 'lab_scientist', label: 'Lab Scientist' },
  { value: 'doctor',        label: 'Doctor' },
]

const ROLE_COLORS: Record<string, string> = {
  admin:         'bg-red-100 text-red-700',
  finance:       'bg-green-100 text-green-700',
  front_desk:    'bg-sky-100 text-sky-700',
  lab_scientist: 'bg-purple-100 text-purple-700',
  doctor:        'bg-teal-100 text-teal-700',
}

const BLANK_CREATE = { email: '', password: '', confirm_password: '', full_name: '', role: 'front_desk', phone: '' }
const BLANK_EDIT   = { full_name: '', role: 'front_desk', phone: '' }
const BLANK_PW     = { password: '', confirm_password: '' }

// ── Helpers ────────────────────────────────────────────────────────────────────

function roleLabel(role: string) {
  return ROLE_OPTIONS.find(r => r.value === role)?.label ?? role
}

function timeAgo(iso: string | null) {
  if (!iso) return 'Never'
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

async function callManageUsers(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('manage-users', { body })
  if (error) {
    let msg = error.message ?? 'Request failed'
    try {
      const parsed = data as { error?: string } | null
      if (parsed?.error) msg = parsed.error
    } catch {}
    throw new Error(msg)
  }
  return data as Record<string, unknown>
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function UserManagement() {
  const [users, setUsers] = useState<StaffUser[]>([])
  const [loading, setLoading] = useState(true)
  const [flash, setFlash] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null)
  const [openMenu, setOpenMenu] = useState<string | null>(null)

  // Modal state
  const [createOpen, setCreateOpen]   = useState(false)
  const [editOpen, setEditOpen]       = useState(false)
  const [pwOpen, setPwOpen]           = useState(false)
  const [deleteOpen, setDeleteOpen]   = useState(false)
  const [linkOpen, setLinkOpen]       = useState(false)

  const [target, setTarget] = useState<StaffUser | null>(null)

  const [createForm, setCreateForm] = useState(BLANK_CREATE)
  const [editForm, setEditForm]     = useState(BLANK_EDIT)
  const [pwForm, setPwForm]         = useState(BLANK_PW)
  const [resetLink, setResetLink]   = useState('')
  const [copied, setCopied]         = useState(false)

  const [saving, setSaving] = useState(false)
  const [modalErr, setModalErr] = useState('')

  // ── Data ───────────────────────────────────────────────────────────────────

  async function load() {
    setLoading(true)
    try {
      const res = await callManageUsers({ action: 'list' })
      const list = (res.users as StaffUser[]) ?? []
      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      setUsers(list)
    } catch (e) {
      showFlash((e as Error).message, 'err')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  function showFlash(msg: string, type: 'ok' | 'err' = 'ok') {
    setFlash({ msg, type })
    setTimeout(() => setFlash(null), 4000)
  }

  // ── Open modals ────────────────────────────────────────────────────────────

  function openEdit(u: StaffUser) {
    setTarget(u)
    setEditForm({ full_name: u.full_name, role: u.role, phone: u.phone ?? '' })
    setModalErr('')
    setEditOpen(true)
    setOpenMenu(null)
  }

  function openPw(u: StaffUser) {
    setTarget(u)
    setPwForm(BLANK_PW)
    setModalErr('')
    setPwOpen(true)
    setOpenMenu(null)
  }

  function openDelete(u: StaffUser) {
    setTarget(u)
    setDeleteOpen(true)
    setOpenMenu(null)
  }

  async function openResetLink(u: StaffUser) {
    setOpenMenu(null)
    setTarget(u)
    setResetLink('')
    setCopied(false)
    setLinkOpen(true)
    try {
      const res = await callManageUsers({
        action: 'get_reset_link',
        email: u.email,
        redirect_to: window.location.origin + '/admin/login',
      })
      setResetLink((res.link as string) ?? '')
    } catch (e) {
      setResetLink('')
      showFlash((e as Error).message, 'err')
      setLinkOpen(false)
    }
  }

  // ── Actions ────────────────────────────────────────────────────────────────

  async function handleCreate() {
    setModalErr('')
    if (!createForm.email || !createForm.password || !createForm.full_name)
      return setModalErr('Email, password and full name are required.')
    if (createForm.password.length < 6)
      return setModalErr('Password must be at least 6 characters.')
    if (createForm.password !== createForm.confirm_password)
      return setModalErr('Passwords do not match.')

    setSaving(true)
    try {
      await callManageUsers({
        action: 'create',
        email: createForm.email.trim(),
        password: createForm.password,
        full_name: createForm.full_name.trim(),
        role: createForm.role,
        phone: createForm.phone.trim() || undefined,
      })
      setCreateOpen(false)
      setCreateForm(BLANK_CREATE)
      showFlash(`${createForm.full_name} created successfully.`)
      load()
    } catch (e) {
      setModalErr((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleEdit() {
    if (!target) return
    setModalErr('')
    if (!editForm.full_name.trim()) return setModalErr('Full name is required.')

    setSaving(true)
    try {
      await callManageUsers({
        action: 'update_profile',
        user_id: target.id,
        full_name: editForm.full_name.trim(),
        role: editForm.role,
        phone: editForm.phone.trim() || undefined,
      })
      setEditOpen(false)
      showFlash('Profile updated.')
      load()
    } catch (e) {
      setModalErr((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleChangePassword() {
    if (!target) return
    setModalErr('')
    if (!pwForm.password) return setModalErr('Password is required.')
    if (pwForm.password.length < 6) return setModalErr('Password must be at least 6 characters.')
    if (pwForm.password !== pwForm.confirm_password) return setModalErr('Passwords do not match.')

    setSaving(true)
    try {
      await callManageUsers({ action: 'update_password', user_id: target.id, password: pwForm.password })
      setPwOpen(false)
      showFlash(`Password updated for ${target.full_name}.`)
    } catch (e) {
      setModalErr((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!target) return
    setSaving(true)
    try {
      await callManageUsers({ action: 'delete', user_id: target.id })
      setDeleteOpen(false)
      showFlash(`${target.full_name} deleted permanently.`)
      load()
    } catch (e) {
      showFlash((e as Error).message, 'err')
      setDeleteOpen(false)
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleActive(u: StaffUser) {
    setOpenMenu(null)
    try {
      await callManageUsers({ action: 'toggle_active', user_id: u.id, is_active: !u.is_active })
      showFlash(`${u.full_name} ${u.is_active ? 'deactivated' : 'reactivated'}.`)
      load()
    } catch (e) {
      showFlash((e as Error).message, 'err')
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(resetLink)
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <AdminLayout>
      {/* Flash */}
      {flash && (
        <div className={`fixed top-4 right-4 z-50 text-sm font-semibold px-4 py-2.5 rounded-xl shadow-lg text-white ${
          flash.type === 'ok' ? 'bg-green-600' : 'bg-red-600'
        }`}>
          {flash.msg}
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 font-heading">Users</h1>
          <p className="text-gray-500 text-sm mt-0.5">Create and manage staff accounts</p>
        </div>
        <button
          onClick={() => { setCreateForm(BLANK_CREATE); setModalErr(''); setCreateOpen(true) }}
          className="flex items-center gap-2 px-4 py-2 bg-brand text-white rounded-xl text-sm font-semibold hover:opacity-90 transition-opacity"
        >
          <UserPlus size={16} /> Create User
        </button>
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : (
        <div className="bg-white/85 border border-black/8 rounded-2xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-black/8 bg-gray-50/60">
                <th className="text-left px-5 py-3 font-semibold text-gray-600">Name</th>
                <th className="text-left px-5 py-3 font-semibold text-gray-600">Email</th>
                <th className="text-left px-5 py-3 font-semibold text-gray-600">Role</th>
                <th className="text-left px-5 py-3 font-semibold text-gray-600">Phone</th>
                <th className="text-left px-5 py-3 font-semibold text-gray-600">Last Login</th>
                <th className="text-left px-5 py-3 font-semibold text-gray-600">Status</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody>
              {users.length === 0 ? (
                <tr><td colSpan={7} className="text-center py-16 text-gray-400">No staff accounts yet.</td></tr>
              ) : users.map(u => (
                <tr key={u.id} className="border-b border-black/5 hover:bg-gray-50/40 transition-colors">
                  <td className="px-5 py-3 font-medium text-gray-900">{u.full_name ?? '—'}</td>
                  <td className="px-5 py-3 text-gray-500 font-mono text-xs">{u.email}</td>
                  <td className="px-5 py-3">
                    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${ROLE_COLORS[u.role] ?? 'bg-gray-100 text-gray-600'}`}>
                      {roleLabel(u.role)}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-gray-500">{u.phone ?? '—'}</td>
                  <td className="px-5 py-3 text-gray-400 text-xs">{timeAgo(u.last_sign_in_at)}</td>
                  <td className="px-5 py-3">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                      u.is_active ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-400'
                    }`}>
                      {u.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right relative">
                    <button
                      onClick={() => setOpenMenu(openMenu === u.id ? null : u.id)}
                      className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                    >
                      <MoreVertical size={16} />
                    </button>

                    {openMenu === u.id && (
                      <>
                        {/* Backdrop */}
                        <div className="fixed inset-0 z-10" onClick={() => setOpenMenu(null)} />
                        <div className="absolute right-4 top-10 z-20 bg-white border border-black/8 rounded-xl shadow-lg py-1 w-48 text-left">
                          <MenuBtn icon={<Edit size={14} />} label="Edit Profile" onClick={() => openEdit(u)} />
                          <MenuBtn icon={<KeyRound size={14} />} label="Change Password" onClick={() => openPw(u)} />
                          <MenuBtn icon={<Link2 size={14} />} label="Get Reset Link" onClick={() => openResetLink(u)} />
                          <div className="my-1 border-t border-black/6" />
                          {u.is_active ? (
                            <MenuBtn icon={<UserX size={14} />} label="Deactivate" onClick={() => handleToggleActive(u)} danger />
                          ) : (
                            <MenuBtn icon={<UserCheck size={14} />} label="Reactivate" onClick={() => handleToggleActive(u)} />
                          )}
                          <MenuBtn icon={<Trash2 size={14} />} label="Delete Permanently" onClick={() => openDelete(u)} danger />
                        </div>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Modal: Create User ── */}
      {createOpen && (
        <Modal title="Create New User" onClose={() => setCreateOpen(false)}>
          <div className="space-y-3">
            <Field label="Full Name *">
              <input autoFocus value={createForm.full_name} onChange={e => setCreateForm(f => ({ ...f, full_name: e.target.value }))}
                className={INPUT} placeholder="e.g. Dr. Amaka Obi" />
            </Field>
            <Field label="Email Address *">
              <input type="email" value={createForm.email} onChange={e => setCreateForm(f => ({ ...f, email: e.target.value }))}
                className={INPUT} placeholder="amaka@oscarlab.ng" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Password *">
                <input type="password" value={createForm.password} onChange={e => setCreateForm(f => ({ ...f, password: e.target.value }))}
                  className={INPUT} placeholder="Min. 6 characters" />
              </Field>
              <Field label="Confirm Password *">
                <input type="password" value={createForm.confirm_password} onChange={e => setCreateForm(f => ({ ...f, confirm_password: e.target.value }))}
                  className={INPUT} placeholder="Repeat password" />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Role *">
                <select value={createForm.role} onChange={e => setCreateForm(f => ({ ...f, role: e.target.value }))} className={INPUT}>
                  {ROLE_OPTIONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </Field>
              <Field label="Phone">
                <input value={createForm.phone} onChange={e => setCreateForm(f => ({ ...f, phone: e.target.value }))}
                  className={INPUT} placeholder="+234…" />
              </Field>
            </div>
            {modalErr && <ErrBox msg={modalErr} />}
            <div className="flex gap-3 pt-1">
              <Btn variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Btn>
              <Btn loading={saving} onClick={handleCreate}>Create User</Btn>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Modal: Edit Profile ── */}
      {editOpen && target && (
        <Modal title={`Edit — ${target.full_name}`} onClose={() => setEditOpen(false)}>
          <div className="space-y-3">
            <Field label="Full Name *">
              <input autoFocus value={editForm.full_name} onChange={e => setEditForm(f => ({ ...f, full_name: e.target.value }))} className={INPUT} />
            </Field>
            <Field label="Role">
              <select value={editForm.role} onChange={e => setEditForm(f => ({ ...f, role: e.target.value }))} className={INPUT}>
                {ROLE_OPTIONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </Field>
            <Field label="Phone">
              <input value={editForm.phone} onChange={e => setEditForm(f => ({ ...f, phone: e.target.value }))} className={INPUT} placeholder="+234…" />
            </Field>
            {modalErr && <ErrBox msg={modalErr} />}
            <div className="flex gap-3 pt-1">
              <Btn variant="outline" onClick={() => setEditOpen(false)}>Cancel</Btn>
              <Btn loading={saving} onClick={handleEdit}>Save Changes</Btn>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Modal: Change Password ── */}
      {pwOpen && target && (
        <Modal title={`Change Password — ${target.full_name}`} onClose={() => setPwOpen(false)}>
          <p className="text-xs text-gray-500 mb-3">
            Set a new password directly. The user will be able to log in with this password immediately.
          </p>
          <div className="space-y-3">
            <Field label="New Password *">
              <input autoFocus type="password" value={pwForm.password} onChange={e => setPwForm(f => ({ ...f, password: e.target.value }))}
                className={INPUT} placeholder="Min. 6 characters" />
            </Field>
            <Field label="Confirm Password *">
              <input type="password" value={pwForm.confirm_password} onChange={e => setPwForm(f => ({ ...f, confirm_password: e.target.value }))}
                className={INPUT} placeholder="Repeat password" />
            </Field>
            {modalErr && <ErrBox msg={modalErr} />}
            <div className="flex gap-3 pt-1">
              <Btn variant="outline" onClick={() => setPwOpen(false)}>Cancel</Btn>
              <Btn loading={saving} onClick={handleChangePassword}>Set Password</Btn>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Modal: Delete Confirm ── */}
      {deleteOpen && target && (
        <Modal title="Delete User Permanently?" onClose={() => setDeleteOpen(false)}>
          <div className="flex items-start gap-3 mb-5">
            <div className="w-9 h-9 rounded-xl bg-red-100 flex items-center justify-center flex-shrink-0 mt-0.5">
              <ShieldAlert size={18} className="text-red-600" />
            </div>
            <div>
              <p className="text-sm text-gray-800 font-medium">{target.full_name}</p>
              <p className="text-xs text-gray-500 font-mono">{target.email}</p>
              <p className="text-sm text-gray-600 mt-2">
                This permanently removes their login access, profile, and all associated data. This cannot be undone.
              </p>
            </div>
          </div>
          <div className="flex gap-3">
            <Btn variant="outline" onClick={() => setDeleteOpen(false)}>Cancel</Btn>
            <Btn variant="danger" loading={saving} onClick={handleDelete}>Delete Permanently</Btn>
          </div>
        </Modal>
      )}

      {/* ── Modal: Reset Link ── */}
      {linkOpen && target && (
        <Modal title={`Password Reset Link — ${target.full_name}`} onClose={() => setLinkOpen(false)}>
          <p className="text-xs text-gray-500 mb-3">
            Copy this link and share it directly with the user via WhatsApp, SMS, or email. It expires in 1 hour.
          </p>
          {resetLink ? (
            <>
              <div className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 font-mono text-xs text-gray-700 break-all mb-3 select-all">
                {resetLink}
              </div>
              <button
                onClick={copyLink}
                className={`flex items-center gap-2 w-full justify-center py-2.5 rounded-xl text-sm font-semibold transition-all ${
                  copied ? 'bg-green-600 text-white' : 'bg-brand text-white hover:opacity-90'
                }`}
              >
                {copied ? <><Check size={15} /> Copied!</> : <><Copy size={15} /> Copy Link</>}
              </button>
            </>
          ) : (
            <div className="flex justify-center py-6"><Spinner /></div>
          )}
        </Modal>
      )}
    </AdminLayout>
  )
}

// ── Small shared components ────────────────────────────────────────────────────

const INPUT = 'w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 bg-white'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs font-semibold text-gray-600 mb-1 block">{label}</label>
      {children}
    </div>
  )
}

function ErrBox({ msg }: { msg: string }) {
  return <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg">{msg}</p>
}

function Btn({ children, onClick, variant = 'primary', loading = false }: {
  children: React.ReactNode
  onClick?: () => void
  variant?: 'primary' | 'outline' | 'danger'
  loading?: boolean
}) {
  const base = 'flex-1 py-2 rounded-xl text-sm font-semibold transition-opacity disabled:opacity-60 flex items-center justify-center gap-2'
  const styles = {
    primary: 'bg-brand text-white hover:opacity-90',
    outline: 'border border-gray-200 text-gray-700 hover:bg-gray-50',
    danger:  'bg-red-600 text-white hover:opacity-90',
  }
  return (
    <button onClick={onClick} disabled={loading} className={`${base} ${styles[variant]}`}>
      {loading ? <Spinner size={4} /> : children}
    </button>
  )
}

function MenuBtn({ icon, label, onClick, danger = false }: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm transition-colors ${
        danger ? 'text-red-600 hover:bg-red-50' : 'text-gray-700 hover:bg-gray-50'
      }`}
    >
      {icon} {label}
    </button>
  )
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
        <h2 className="font-heading font-bold text-gray-900 text-lg mb-4">{title}</h2>
        {children}
      </div>
    </div>
  )
}
