import { useEffect, useState } from 'react'
import {
  FlaskConical, Plus, Package, ChevronDown, ChevronRight,
  AlertTriangle, CheckCircle, XCircle, Edit, Trash2, Link2, Archive
} from 'lucide-react'
import AdminLayout from '../../components/admin/AdminLayout'
import Spinner from '../../components/ui/Spinner'
import { supabase } from '../../lib/supabase'

// ── Types ──────────────────────────────────────────────────────────────────────

interface Reagent {
  id: string
  name: string
  description: string | null
  type: 'liquid' | 'solid' | 'kit' | 'other'
  unit: string
  reorder_alert_at: number
  notes: string | null
  is_active: boolean
  created_at: string
}

interface ReagentTestLink {
  id: string
  reagent_id: string
  test_type_id: string
  test_name: string
}

interface ReagentBatch {
  id: string
  reagent_id: string
  purchased_at: string
  quantity_units: number
  estimated_tests_per_unit: number
  supplier: string | null
  unit_cost: number | null
  batch_ref: string | null
  is_exhausted: boolean
  exhausted_at: string | null
  notes: string | null
}

interface TestType {
  id: string
  name: string
  code: string | null
}

interface VerifiedResult {
  test_type_id: string
  verified_at: string
}

interface ReagentRow extends Reagent {
  linkedTests: ReagentTestLink[]
  batches: ReagentBatch[]
  activeBatch: ReagentBatch | null
  usedTests: number
  totalCapacity: number
  remainingPct: number
}

// ── Helpers ────────────────────────────────────────────────────────────────────

const TYPE_LABEL: Record<string, string> = {
  liquid: 'Liquid',
  solid: 'Solid',
  kit: 'Kit',
  other: 'Other',
}

const TYPE_COLOR: Record<string, string> = {
  liquid: 'bg-sky-100 text-sky-700',
  solid:  'bg-orange-100 text-orange-700',
  kit:    'bg-purple-100 text-purple-700',
  other:  'bg-gray-100 text-gray-600',
}

function computeUsage(
  batch: ReagentBatch,
  linkedTestTypeIds: string[],
  allResults: VerifiedResult[],
): { usedTests: number; totalCapacity: number; remainingPct: number } {
  const totalCapacity = batch.quantity_units * batch.estimated_tests_per_unit
  const batchStart = new Date(batch.purchased_at)
  const batchEnd = batch.is_exhausted && batch.exhausted_at ? new Date(batch.exhausted_at) : null

  const usedTests = allResults.filter(r =>
    linkedTestTypeIds.includes(r.test_type_id) &&
    new Date(r.verified_at) >= batchStart &&
    (!batchEnd || new Date(r.verified_at) < batchEnd)
  ).length

  const remainingPct = totalCapacity === 0
    ? 0
    : Math.max(0, Math.round(((totalCapacity - usedTests) / totalCapacity) * 100))

  return { usedTests, totalCapacity, remainingPct }
}

function StockBar({ pct, alertAt }: { pct: number; alertAt: number }) {
  const isLow = pct <= alertAt
  const color = pct > 50 ? '#16a34a' : pct > alertAt ? '#d97706' : '#dc2626'
  return (
    <div className="flex items-center gap-2 min-w-[120px]">
      <div className="flex-1 bg-gray-100 rounded-full h-2 overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
      <span className={`text-xs font-semibold tabular-nums w-9 text-right ${isLow ? 'text-red-600' : 'text-gray-700'}`}>
        {pct}%
      </span>
    </div>
  )
}

// ── Blank forms ────────────────────────────────────────────────────────────────

const BLANK_REAGENT: { name: string; description: string; type: Reagent['type']; unit: string; reorder_alert_at: number; notes: string } = { name: '', description: '', type: 'liquid', unit: 'mL', reorder_alert_at: 20, notes: '' }
const BLANK_BATCH = {
  purchased_at: new Date().toISOString().slice(0, 16),
  quantity_units: 1,
  estimated_tests_per_unit: 50,
  supplier: '',
  unit_cost: '',
  batch_ref: '',
  notes: '',
}

// ── Main Component ─────────────────────────────────────────────────────────────

export default function Inventory() {
  const [tab, setTab] = useState<'reagents' | 'log'>('reagents')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)

  const [reagents, setReagents] = useState<ReagentRow[]>([])
  const [allBatches, setAllBatches] = useState<(ReagentBatch & { reagent_name: string })[]>([])
  const [allTestTypes, setAllTestTypes] = useState<TestType[]>([])
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())

  // Modals
  const [reagentModal, setReagentModal] = useState(false)
  const [editingReagent, setEditingReagent] = useState<Reagent | null>(null)
  const [reagentForm, setReagentForm] = useState(BLANK_REAGENT)
  const [reagentError, setReagentError] = useState('')

  const [batchModal, setBatchModal] = useState(false)
  const [batchReagentId, setBatchReagentId] = useState<string | null>(null)
  const [batchForm, setBatchForm] = useState(BLANK_BATCH)
  const [batchError, setBatchError] = useState('')

  const [linkModal, setLinkModal] = useState(false)
  const [linkReagentId, setLinkReagentId] = useState<string | null>(null)
  const [linkedIds, setLinkedIds] = useState<Set<string>>(new Set())

  const [exhaustConfirm, setExhaustConfirm] = useState<ReagentBatch | null>(null)

  const [logFilter, setLogFilter] = useState('')

  // ── Load ───────────────────────────────────────────────────────────────────

  async function load() {
    try {
      setLoading(true)
      const [reagentsRes, linksRes, batchesRes, testTypesRes, resultsRes] = await Promise.all([
        supabase.from('reagents').select('*').order('name'),
        supabase.from('reagent_test_links').select('id, reagent_id, test_type_id, test_types!test_type_id(name)').order('test_type_id'),
        supabase.from('reagent_batches').select('*').order('purchased_at', { ascending: false }),
        supabase.from('test_types').select('id, name, code').eq('is_active', true).order('name'),
        supabase.from('order_results').select('test_type_id, verified_at').eq('status', 'verified'),
      ])

      if (reagentsRes.error) throw reagentsRes.error
      if (linksRes.error) throw linksRes.error
      if (batchesRes.error) throw batchesRes.error
      if (testTypesRes.error) throw testTypesRes.error
      if (resultsRes.error) throw resultsRes.error

      const rawLinks = (linksRes.data ?? []) as unknown as {
        id: string; reagent_id: string; test_type_id: string; test_types: { name: string } | null
      }[]

      const links: ReagentTestLink[] = rawLinks.map(l => ({
        id: l.id,
        reagent_id: l.reagent_id,
        test_type_id: l.test_type_id,
        test_name: l.test_types?.name ?? '(unknown)',
      }))

      const batches = (batchesRes.data ?? []) as ReagentBatch[]
      const results = (resultsRes.data ?? []) as VerifiedResult[]

      const reagentRows: ReagentRow[] = (reagentsRes.data ?? []).map(r => {
        const myLinks = links.filter(l => l.reagent_id === r.id)
        const myBatches = batches.filter(b => b.reagent_id === r.id)
        const activeBatch = myBatches.find(b => !b.is_exhausted) ?? null
        const linkedTestTypeIds = myLinks.map(l => l.test_type_id)

        let usedTests = 0, totalCapacity = 0, remainingPct = 0
        if (activeBatch) {
          ({ usedTests, totalCapacity, remainingPct } = computeUsage(activeBatch, linkedTestTypeIds, results))
        }

        return { ...r, linkedTests: myLinks, batches: myBatches, activeBatch, usedTests, totalCapacity, remainingPct }
      })

      const reagentById = Object.fromEntries((reagentsRes.data ?? []).map(r => [r.id, r.name]))
      const enrichedBatches = batches.map(b => ({ ...b, reagent_name: reagentById[b.reagent_id] ?? '—' }))

      setReagents(reagentRows)
      setAllBatches(enrichedBatches)
      setAllTestTypes((testTypesRes.data ?? []) as TestType[])
    } catch (err) {
      console.error('Inventory load error:', err)
      setError('Failed to load inventory data.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  function showFlash(msg: string) {
    setFlash(msg)
    setTimeout(() => setFlash(null), 3000)
  }

  // ── Reagent CRUD ───────────────────────────────────────────────────────────

  function openAddReagent() {
    setEditingReagent(null)
    setReagentForm(BLANK_REAGENT)
    setReagentError('')
    setReagentModal(true)
  }

  function openEditReagent(r: ReagentRow) {
    setEditingReagent(r)
    setReagentForm({
      name: r.name,
      description: r.description ?? '',
      type: r.type,
      unit: r.unit,
      reorder_alert_at: r.reorder_alert_at,
      notes: r.notes ?? '',
    })
    setReagentError('')
    setReagentModal(true)
  }

  async function saveReagent() {
    if (!reagentForm.name.trim()) { setReagentError('Name is required.'); return }
    const payload = {
      name: reagentForm.name.trim(),
      description: reagentForm.description.trim() || null,
      type: reagentForm.type,
      unit: reagentForm.unit.trim() || 'unit',
      reorder_alert_at: Number(reagentForm.reorder_alert_at),
      notes: reagentForm.notes.trim() || null,
    }
    const { error } = editingReagent
      ? await supabase.from('reagents').update(payload).eq('id', editingReagent.id)
      : await supabase.from('reagents').insert(payload)
    if (error) { setReagentError(error.message); return }
    setReagentModal(false)
    showFlash(editingReagent ? 'Reagent updated.' : 'Reagent added.')
    load()
  }

  async function deleteReagent(r: ReagentRow) {
    if (!confirm(`Delete reagent "${r.name}"? This will also remove all linked tests and batch history.`)) return
    await supabase.from('reagents').delete().eq('id', r.id)
    showFlash('Reagent deleted.')
    load()
  }

  // ── Batch CRUD ─────────────────────────────────────────────────────────────

  function openBatchModal(reagentId: string) {
    setBatchReagentId(reagentId)
    setBatchForm(BLANK_BATCH)
    setBatchError('')
    setBatchModal(true)
  }

  async function saveBatch() {
    if (!batchReagentId) return
    if (!batchForm.purchased_at) { setBatchError('Purchase date is required.'); return }
    if (Number(batchForm.quantity_units) < 1) { setBatchError('Quantity must be at least 1.'); return }
    if (Number(batchForm.estimated_tests_per_unit) < 1) { setBatchError('Estimated tests/unit must be at least 1.'); return }

    const { error } = await supabase.from('reagent_batches').insert({
      reagent_id: batchReagentId,
      purchased_at: new Date(batchForm.purchased_at).toISOString(),
      quantity_units: Number(batchForm.quantity_units),
      estimated_tests_per_unit: Number(batchForm.estimated_tests_per_unit),
      supplier: batchForm.supplier.trim() || null,
      unit_cost: batchForm.unit_cost ? Number(batchForm.unit_cost) : null,
      batch_ref: batchForm.batch_ref.trim() || null,
      notes: batchForm.notes.trim() || null,
    })
    if (error) { setBatchError(error.message); return }
    setBatchModal(false)
    showFlash('Batch logged.')
    load()
  }

  async function markExhausted(batch: ReagentBatch) {
    await supabase.from('reagent_batches').update({
      is_exhausted: true,
      exhausted_at: new Date().toISOString(),
    }).eq('id', batch.id)
    setExhaustConfirm(null)
    showFlash('Batch marked as exhausted.')
    load()
  }

  // ── Test Links ─────────────────────────────────────────────────────────────

  function openLinkModal(r: ReagentRow) {
    setLinkReagentId(r.id)
    setLinkedIds(new Set(r.linkedTests.map(l => l.test_type_id)))
    setLinkModal(true)
  }

  async function saveLinks() {
    if (!linkReagentId) return
    const r = reagents.find(x => x.id === linkReagentId)
    if (!r) return

    const existing = new Set(r.linkedTests.map(l => l.test_type_id))
    const toAdd = [...linkedIds].filter(id => !existing.has(id))
    const toRemove = r.linkedTests.filter(l => !linkedIds.has(l.test_type_id)).map(l => l.id)

    await Promise.all([
      toAdd.length > 0
        ? supabase.from('reagent_test_links').insert(toAdd.map(test_type_id => ({ reagent_id: linkReagentId, test_type_id })))
        : Promise.resolve(),
      toRemove.length > 0
        ? supabase.from('reagent_test_links').delete().in('id', toRemove)
        : Promise.resolve(),
    ])
    setLinkModal(false)
    showFlash('Test links saved.')
    load()
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  if (loading) return <AdminLayout><div className="flex justify-center py-16"><Spinner /></div></AdminLayout>
  if (error) {
    return (
      <AdminLayout>
        <div className="flex flex-col items-center py-16 gap-3">
          <p className="text-red-600 font-semibold">{error}</p>
          <button onClick={load} className="text-sm text-brand-2 hover:underline">Retry</button>
        </div>
      </AdminLayout>
    )
  }

  const lowStockCount = reagents.filter(r => r.activeBatch && r.remainingPct <= r.reorder_alert_at).length
  const filteredBatches = logFilter
    ? allBatches.filter(b => b.reagent_name.toLowerCase().includes(logFilter.toLowerCase()))
    : allBatches

  return (
    <AdminLayout>
      {/* Flash */}
      {flash && (
        <div className="fixed top-4 right-4 z-50 bg-green-600 text-white text-sm font-semibold px-4 py-2.5 rounded-xl shadow-lg">
          {flash}
        </div>
      )}

      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 font-heading">Inventory</h1>
          <p className="text-gray-500 text-sm mt-0.5">Reagents and consumable stock tracking</p>
        </div>
        {tab === 'reagents' && (
          <button
            onClick={openAddReagent}
            className="flex items-center gap-2 px-4 py-2 bg-brand text-white rounded-xl text-sm font-semibold hover:opacity-90 transition-opacity"
          >
            <Plus size={16} /> Add Reagent
          </button>
        )}
      </div>

      {/* Low stock banner */}
      {lowStockCount > 0 && (
        <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-5">
          <AlertTriangle size={16} className="text-amber-600 flex-shrink-0" />
          <p className="text-sm text-amber-800 font-medium">
            {lowStockCount} reagent{lowStockCount !== 1 ? 's are' : ' is'} running low on stock.
          </p>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mb-5 w-fit">
        {(['reagents', 'log'] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium capitalize transition-all ${
              tab === t ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {t === 'log' ? 'Purchase Log' : 'Reagents'}
          </button>
        ))}
      </div>

      {/* ── Tab: Reagents ── */}
      {tab === 'reagents' && (
        <div className="space-y-3">
          {reagents.length === 0 && (
            <div className="bg-white/85 border border-black/8 rounded-2xl p-10 text-center">
              <FlaskConical size={32} className="mx-auto text-gray-300 mb-3" />
              <p className="text-gray-500 text-sm">No reagents configured yet.</p>
              <button onClick={openAddReagent} className="mt-3 text-sm text-brand-2 hover:underline">
                Add your first reagent
              </button>
            </div>
          )}
          {reagents.map(r => {
            const isExpanded = expandedIds.has(r.id)
            const isLow = r.activeBatch !== null && r.remainingPct <= r.reorder_alert_at
            return (
              <div key={r.id} className="bg-white/85 border border-black/8 rounded-2xl overflow-hidden">
                {/* Row header */}
                <div className="flex items-center gap-3 px-5 py-4">
                  <button
                    onClick={() => setExpandedIds(prev => {
                      const next = new Set(prev)
                      next.has(r.id) ? next.delete(r.id) : next.add(r.id)
                      return next
                    })}
                    className="text-gray-400 hover:text-gray-700 flex-shrink-0"
                  >
                    {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  </button>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-gray-900 text-sm">{r.name}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${TYPE_COLOR[r.type]}`}>
                        {TYPE_LABEL[r.type]}
                      </span>
                      {!r.is_active && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-400">Inactive</span>
                      )}
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {r.linkedTests.length} test{r.linkedTests.length !== 1 ? 's' : ''} linked
                      {r.unit ? ` · ${r.unit}` : ''}
                    </p>
                  </div>

                  {/* Stock status */}
                  <div className="flex items-center gap-4 flex-shrink-0">
                    {r.activeBatch ? (
                      <>
                        <div className="text-right hidden sm:block">
                          <p className="text-xs text-gray-500">
                            {r.usedTests} / {r.totalCapacity} tests used
                          </p>
                          <p className="text-xs text-gray-400">
                            Cap: {r.activeBatch.quantity_units} × {r.activeBatch.estimated_tests_per_unit}
                          </p>
                        </div>
                        <StockBar pct={r.remainingPct} alertAt={r.reorder_alert_at} />
                        {isLow && <AlertTriangle size={15} className="text-red-500 flex-shrink-0" />}
                      </>
                    ) : (
                      <span className="text-xs text-gray-400 italic">No active batch</span>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => openBatchModal(r.id)}
                      title="Log new batch"
                      className="p-1.5 rounded-lg text-gray-400 hover:text-brand-2 hover:bg-gray-100"
                    >
                      <Package size={15} />
                    </button>
                    <button
                      onClick={() => openLinkModal(r)}
                      title="Link test types"
                      className="p-1.5 rounded-lg text-gray-400 hover:text-brand-2 hover:bg-gray-100"
                    >
                      <Link2 size={15} />
                    </button>
                    <button
                      onClick={() => openEditReagent(r)}
                      title="Edit reagent"
                      className="p-1.5 rounded-lg text-gray-400 hover:text-brand-2 hover:bg-gray-100"
                    >
                      <Edit size={15} />
                    </button>
                    <button
                      onClick={() => deleteReagent(r)}
                      title="Delete reagent"
                      className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {/* Expanded details */}
                {isExpanded && (
                  <div className="border-t border-black/8 px-5 py-4 bg-gray-50/50 space-y-4">
                    {/* Linked Tests */}
                    <div>
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Linked Test Types</p>
                      {r.linkedTests.length === 0 ? (
                        <p className="text-xs text-gray-400">No test types linked.{' '}
                          <button onClick={() => openLinkModal(r)} className="text-brand-2 hover:underline">Link now</button>
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {r.linkedTests.map(l => (
                            <span key={l.id} className="text-xs px-2.5 py-1 bg-teal-50 text-teal-700 rounded-lg font-medium">
                              {l.test_name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Batch History */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Batch History</p>
                        <button onClick={() => openBatchModal(r.id)} className="text-xs text-brand-2 hover:underline flex items-center gap-1">
                          <Plus size={12} /> Log new batch
                        </button>
                      </div>
                      {r.batches.length === 0 ? (
                        <p className="text-xs text-gray-400">No batches logged yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {r.batches.map(b => (
                            <div key={b.id} className="flex items-center gap-3 text-xs bg-white rounded-lg px-3 py-2 border border-black/6">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-medium text-gray-800">
                                    {new Date(b.purchased_at).toLocaleDateString()}
                                  </span>
                                  {b.supplier && <span className="text-gray-500">{b.supplier}</span>}
                                  {b.batch_ref && <span className="font-mono text-gray-400">#{b.batch_ref}</span>}
                                </div>
                                <p className="text-gray-400 mt-0.5">
                                  {b.quantity_units} unit{b.quantity_units !== 1 ? 's' : ''} × {b.estimated_tests_per_unit} tests
                                  = {b.quantity_units * b.estimated_tests_per_unit} total capacity
                                  {b.unit_cost != null ? ` · ₦${Number(b.unit_cost).toLocaleString()}/unit` : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 flex-shrink-0">
                                {b.is_exhausted ? (
                                  <span className="flex items-center gap-1 text-gray-400">
                                    <XCircle size={13} /> Exhausted {b.exhausted_at ? new Date(b.exhausted_at).toLocaleDateString() : ''}
                                  </span>
                                ) : (
                                  <>
                                    <span className="flex items-center gap-1 text-green-600">
                                      <CheckCircle size={13} /> Active
                                    </span>
                                    <button
                                      onClick={() => setExhaustConfirm(b)}
                                      className="flex items-center gap-1 text-gray-400 hover:text-amber-600 hover:bg-amber-50 px-2 py-0.5 rounded-lg transition-colors"
                                    >
                                      <Archive size={12} /> Mark exhausted
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {r.notes && (
                      <p className="text-xs text-gray-400 italic">{r.notes}</p>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* ── Tab: Purchase Log ── */}
      {tab === 'log' && (
        <div className="bg-white/85 border border-black/8 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-black/8 flex items-center gap-3">
            <input
              value={logFilter}
              onChange={e => setLogFilter(e.target.value)}
              placeholder="Filter by reagent name…"
              className="flex-1 max-w-xs text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand/30"
            />
            <span className="text-xs text-gray-400">{filteredBatches.length} records</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-black/8 bg-gray-50/60">
                  {['Date', 'Reagent', 'Supplier', 'Qty', 'Tests/Unit', 'Total Cap.', 'Batch Ref', 'Unit Cost', 'Status'].map(h => (
                    <th key={h} className="text-left px-5 py-3 font-semibold text-gray-600 whitespace-nowrap text-xs">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredBatches.length === 0 ? (
                  <tr><td colSpan={9} className="text-center py-12 text-gray-400">No batches recorded yet.</td></tr>
                ) : filteredBatches.map(b => (
                  <tr key={b.id} className="border-b border-black/5 hover:bg-gray-50/40">
                    <td className="px-5 py-3 whitespace-nowrap text-gray-700">{new Date(b.purchased_at).toLocaleDateString()}</td>
                    <td className="px-5 py-3 font-medium text-gray-900 whitespace-nowrap">{b.reagent_name}</td>
                    <td className="px-5 py-3 text-gray-500">{b.supplier ?? '—'}</td>
                    <td className="px-5 py-3 tabular-nums text-gray-700">{b.quantity_units}</td>
                    <td className="px-5 py-3 tabular-nums text-gray-700">{b.estimated_tests_per_unit}</td>
                    <td className="px-5 py-3 tabular-nums font-semibold text-gray-900">{b.quantity_units * b.estimated_tests_per_unit}</td>
                    <td className="px-5 py-3 font-mono text-gray-400 text-xs">{b.batch_ref ?? '—'}</td>
                    <td className="px-5 py-3 tabular-nums text-gray-700">{b.unit_cost != null ? `₦${Number(b.unit_cost).toLocaleString()}` : '—'}</td>
                    <td className="px-5 py-3">
                      {b.is_exhausted ? (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">
                          Exhausted {b.exhausted_at ? new Date(b.exhausted_at).toLocaleDateString() : ''}
                        </span>
                      ) : (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-green-50 text-green-700">Active</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Modal: Add/Edit Reagent ── */}
      {reagentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <h2 className="font-heading font-bold text-gray-900 text-lg mb-5">
              {editingReagent ? 'Edit Reagent' : 'Add Reagent'}
            </h2>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1 block">Name *</label>
                <input
                  value={reagentForm.name}
                  onChange={e => setReagentForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
                  placeholder="e.g. HCl Solution"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1 block">Type</label>
                  <select
                    value={reagentForm.type}
                    onChange={e => setReagentForm(f => ({ ...f, type: e.target.value as Reagent['type'] }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
                  >
                    <option value="liquid">Liquid</option>
                    <option value="solid">Solid</option>
                    <option value="kit">Kit</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1 block">Unit</label>
                  <input
                    value={reagentForm.unit}
                    onChange={e => setReagentForm(f => ({ ...f, unit: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
                    placeholder="mL, box, kit…"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1 block">
                  Low-stock alert at (% remaining)
                </label>
                <input
                  type="number"
                  min="0" max="100"
                  value={reagentForm.reorder_alert_at}
                  onChange={e => setReagentForm(f => ({ ...f, reorder_alert_at: Number(e.target.value) }))}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1 block">Description</label>
                <textarea
                  value={reagentForm.description}
                  onChange={e => setReagentForm(f => ({ ...f, description: e.target.value }))}
                  rows={2}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 resize-none"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1 block">Notes</label>
                <textarea
                  value={reagentForm.notes}
                  onChange={e => setReagentForm(f => ({ ...f, notes: e.target.value }))}
                  rows={2}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 resize-none"
                />
              </div>
              {reagentError && <p className="text-xs text-red-600">{reagentError}</p>}
            </div>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setReagentModal(false)} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50">
                Cancel
              </button>
              <button onClick={saveReagent} className="flex-1 py-2 bg-brand text-white rounded-xl text-sm font-semibold hover:opacity-90">
                {editingReagent ? 'Save Changes' : 'Add Reagent'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Log Batch ── */}
      {batchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <h2 className="font-heading font-bold text-gray-900 text-lg mb-1">Log New Batch</h2>
            <p className="text-xs text-gray-500 mb-5">
              Record a new purchase. Estimated tests/unit lets us infer how much is left as tests are verified.
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1 block">Purchase Date *</label>
                <input
                  type="datetime-local"
                  value={batchForm.purchased_at}
                  onChange={e => setBatchForm(f => ({ ...f, purchased_at: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1 block">Quantity (units) *</label>
                  <input
                    type="number" min="1"
                    value={batchForm.quantity_units}
                    onChange={e => setBatchForm(f => ({ ...f, quantity_units: e.target.value as unknown as number }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1 block">Est. tests per unit *</label>
                  <input
                    type="number" min="1"
                    value={batchForm.estimated_tests_per_unit}
                    onChange={e => setBatchForm(f => ({ ...f, estimated_tests_per_unit: e.target.value as unknown as number }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1 block">Supplier</label>
                  <input
                    value={batchForm.supplier}
                    onChange={e => setBatchForm(f => ({ ...f, supplier: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1 block">Unit Cost (₦)</label>
                  <input
                    type="number" min="0"
                    value={batchForm.unit_cost}
                    onChange={e => setBatchForm(f => ({ ...f, unit_cost: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1 block">Batch Ref / Lot No.</label>
                <input
                  value={batchForm.batch_ref}
                  onChange={e => setBatchForm(f => ({ ...f, batch_ref: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-brand/30"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1 block">Notes</label>
                <textarea
                  value={batchForm.notes}
                  onChange={e => setBatchForm(f => ({ ...f, notes: e.target.value }))}
                  rows={2}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 resize-none"
                />
              </div>
              {batchError && <p className="text-xs text-red-600">{batchError}</p>}
              <p className="text-xs text-gray-400">
                Total capacity: {Number(batchForm.quantity_units || 0) * Number(batchForm.estimated_tests_per_unit || 0)} tests
              </p>
            </div>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setBatchModal(false)} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50">
                Cancel
              </button>
              <button onClick={saveBatch} className="flex-1 py-2 bg-brand text-white rounded-xl text-sm font-semibold hover:opacity-90">
                Log Batch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Link Tests ── */}
      {linkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <h2 className="font-heading font-bold text-gray-900 text-lg mb-1">Link Test Types</h2>
            <p className="text-xs text-gray-500 mb-4">Select the tests that use this reagent.</p>
            <div className="max-h-72 overflow-y-auto space-y-1 border border-gray-100 rounded-xl p-2">
              {allTestTypes.map(tt => (
                <label key={tt.id} className="flex items-center gap-2.5 px-2 py-1.5 hover:bg-gray-50 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={linkedIds.has(tt.id)}
                    onChange={e => {
                      setLinkedIds(prev => {
                        const next = new Set(prev)
                        e.target.checked ? next.add(tt.id) : next.delete(tt.id)
                        return next
                      })
                    }}
                    className="rounded border-gray-300 text-brand accent-brand"
                  />
                  <span className="text-sm text-gray-800">{tt.name}</span>
                  {tt.code && <span className="text-xs text-gray-400 font-mono ml-auto">{tt.code}</span>}
                </label>
              ))}
              {allTestTypes.length === 0 && (
                <p className="text-sm text-gray-400 text-center py-4">No active test types found.</p>
              )}
            </div>
            <p className="text-xs text-gray-400 mt-2">{linkedIds.size} selected</p>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setLinkModal(false)} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50">
                Cancel
              </button>
              <button onClick={saveLinks} className="flex-1 py-2 bg-brand text-white rounded-xl text-sm font-semibold hover:opacity-90">
                Save Links
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Confirm Exhaust ── */}
      {exhaustConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h2 className="font-heading font-bold text-gray-900 text-lg mb-2">Mark Batch as Exhausted?</h2>
            <p className="text-sm text-gray-600 mb-5">
              This records that the batch purchased on{' '}
              <strong>{new Date(exhaustConfirm.purchased_at).toLocaleDateString()}</strong> has been used up and replaced.
              Remaining stock will show as 0 from this point.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setExhaustConfirm(null)} className="flex-1 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50">
                Cancel
              </button>
              <button onClick={() => markExhausted(exhaustConfirm)} className="flex-1 py-2 bg-amber-500 text-white rounded-xl text-sm font-semibold hover:opacity-90">
                Mark Exhausted
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  )
}
