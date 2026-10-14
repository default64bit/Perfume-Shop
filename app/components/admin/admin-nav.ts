import type { Component } from 'vue'
import {
  LayoutDashboard,
  Flower2,
  ShoppingBag,
  MessageSquareText,
  TicketPercent,
  Users,
  Shield,
} from 'lucide-vue-next'

export type AdminNavItem = {
  key: string
  path: string
  icon: Component
  exact?: boolean
}

export const adminNavItems: AdminNavItem[] = [
  { key: 'title', path: '/admin', icon: LayoutDashboard, exact: true },
  { key: 'perfumes', path: '/admin/perfumes', icon: Flower2 },
  { key: 'orders', path: '/admin/orders', icon: ShoppingBag },
  { key: 'reviews', path: '/admin/reviews', icon: MessageSquareText },
  { key: 'discounts', path: '/admin/discounts', icon: TicketPercent },
  { key: 'users', path: '/admin/users', icon: Users },
  { key: 'roles', path: '/admin/roles', icon: Shield },
]
