import { useState } from 'react'
import type { ReactNode } from 'react'
import { Menu } from 'lucide-react'
import Sidebar from './Sidebar'

export default function AdminLayout({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <div className="flex min-h-screen">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <main className="flex-1 min-w-0 overflow-auto">
        {/* Mobile top bar */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-black/8 bg-white/85 backdrop-blur-sm md:hidden">
          <button
            onClick={() => setSidebarOpen(true)}
            className="p-2 rounded-xl text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors"
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
          <p className="text-xs font-bold text-brand uppercase tracking-widest">Oscar Labs</p>
        </div>

        <div className="p-4 md:p-8">
          {children}
        </div>
      </main>
    </div>
  )
}
