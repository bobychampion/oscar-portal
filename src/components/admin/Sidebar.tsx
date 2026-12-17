import { NavLink, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, ClipboardList, Key, Webhook, LogOut,
  Users, UserPlus, ShoppingBag, Receipt,
  BarChart3, BadgeDollarSign, Plus, FlaskConical, UserCircle, Package, X
} from 'lucide-react'
import { signOut } from '../../lib/auth'
import { useAuth } from '../../contexts/AuthContext'

type Role = 'admin' | 'finance' | 'front_desk' | 'lab_scientist' | 'doctor'

interface NavItem {
  to: string
  label: string
  icon: React.ElementType
  roles: Role[]
}

const NAV: NavItem[] = [
  // All roles
  { to: '/admin/dashboard',    label: 'Dashboard',        icon: LayoutDashboard, roles: ['admin','finance','front_desk','lab_scientist','doctor'] },

  // Patient & Tests — internal staff
  { to: '/admin/patients',     label: 'Patients',         icon: Users,           roles: ['admin','front_desk','lab_scientist'] },
  { to: '/admin/patients/new', label: 'Register Patient', icon: UserPlus,        roles: ['admin','front_desk','lab_scientist'] },
  { to: '/admin/orders',       label: 'Tests',            icon: ShoppingBag,     roles: ['admin','finance','front_desk','lab_scientist','doctor'] },
  { to: '/admin/orders/new',   label: 'New Test',         icon: Plus,            roles: ['admin','front_desk','lab_scientist'] },

  // Lab
  { to: '/admin/applications', label: 'Applications',     icon: ClipboardList,   roles: ['admin','finance','front_desk','lab_scientist'] },

  // Finance / Billing
  { to: '/admin/finance',      label: 'Finance',          icon: BarChart3,       roles: ['admin','finance'] },
  { to: '/admin/billing',      label: 'Invoices',         icon: Receipt,         roles: ['admin','finance','front_desk'] },
  { to: '/admin/billing/pricing', label: 'Test Pricing',  icon: BadgeDollarSign, roles: ['admin','lab_scientist'] },

  // Admin + Lab Scientist
  { to: '/admin/inventory',    label: 'Inventory',        icon: Package,         roles: ['admin', 'lab_scientist'] },
  { to: '/admin/test-types',   label: 'Test Types',       icon: FlaskConical,    roles: ['admin', 'lab_scientist'] },
  { to: '/admin/users',        label: 'Users',            icon: Users,           roles: ['admin'] },
  { to: '/admin/api-keys',     label: 'API Keys',         icon: Key,             roles: ['admin'] },
  { to: '/admin/webhooks',     label: 'Webhooks',         icon: Webhook,         roles: ['admin'] },

  // All roles — personal
  { to: '/admin/profile',      label: 'My Profile',       icon: UserCircle,      roles: ['admin','finance','front_desk','lab_scientist','doctor'] },
]

const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  finance: 'Finance',
  front_desk: 'Front Desk',
  lab_scientist: 'Lab Scientist',
  doctor: 'Doctor',
}

interface SidebarProps {
  open: boolean
  onClose: () => void
}

function SidebarContent({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { role } = useAuth()

  async function handleSignOut() {
    await signOut()
    navigate('/admin/login')
  }

  const visibleLinks = NAV.filter(item => role && item.roles.includes(role as Role))

  return (
    <>
      <div className="px-6 py-5 border-b border-black/8 flex items-center justify-between">
        <div>
          <p className="text-xs font-bold text-brand uppercase tracking-widest">Oscar Labs</p>
          <p className="text-sm text-gray-500 mt-0.5">{role ? ROLE_LABELS[role as Role] : 'Portal'}</p>
        </div>
        {/* Close button — mobile only */}
        <button
          onClick={onClose}
          className="md:hidden p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
          aria-label="Close menu"
        >
          <X size={18} />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
        {visibleLinks.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/admin/orders' || to === '/admin/patients' || to === '/admin/billing'}
            onClick={onClose}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150
              ${isActive
                ? 'bg-gradient-to-r from-brand/10 to-brand-2/10 text-brand-2 font-semibold'
                : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
              }`
            }
          >
            <Icon size={18} />
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="px-3 py-4 border-t border-black/8">
        {role && (
          <p className="px-3 py-1 text-xs text-gray-400 mb-1 uppercase tracking-wide font-semibold">
            {ROLE_LABELS[role as Role]}
          </p>
        )}
        <button
          onClick={handleSignOut}
          className="flex items-center gap-3 px-3 py-2.5 w-full rounded-xl text-sm font-medium text-gray-500 hover:text-red-600 hover:bg-red-50 transition-all duration-150"
        >
          <LogOut size={18} />
          Sign Out
        </button>
      </div>
    </>
  )
}

export default function Sidebar({ open, onClose }: SidebarProps) {
  return (
    <>
      {/* Desktop: static sidebar */}
      <aside className="hidden md:flex flex-col w-64 min-h-screen bg-white/90 border-r border-black/8 backdrop-blur-sm flex-shrink-0">
        <SidebarContent onClose={onClose} />
      </aside>

      {/* Mobile: slide-in drawer */}
      <aside
        className={`
          fixed top-0 left-0 h-full z-30 w-64
          flex flex-col
          bg-white/95 border-r border-black/8 backdrop-blur-sm
          transform transition-transform duration-200 ease-in-out
          md:hidden
          ${open ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        <SidebarContent onClose={onClose} />
      </aside>
    </>
  )
}
