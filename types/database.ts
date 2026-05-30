export type Role = "admin" | "host" | "kitchen";

export type TableStatus = "available" | "occupied" | "reserved" | "cleaning";

export type QueueStatus = "waiting" | "called" | "seated" | "left" | "no_show";

export type OrderStatus =
  | "draft"
  | "confirmed"
  | "scheduled"
  | "sent_to_kitchen"
  | "in_progress"
  | "ready"
  | "served"
  | "cancelled";

export interface Restaurant {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  phone: string | null;
  total_tables: number;
  created_at: string;
}

export interface Staff {
  id: string;
  restaurant_id: string;
  name: string;
  role: Role;
  created_at: string;
}

export interface MenuCategory {
  id: string;
  restaurant_id: string;
  name: string;
  sort_order: number;
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  price: number;
  prep_time_mins: number;
  is_available: boolean;
  image_url: string | null;
  sort_order: number;
}

export interface Table {
  id: string;
  restaurant_id: string;
  table_number: string;
  capacity: number;
  status: TableStatus;
  occupied_at: string | null;
}

export interface QueueEntry {
  id: string;
  restaurant_id: string;
  customer_name: string;
  party_size: number;
  phone: string | null;
  status: QueueStatus;
  estimated_wait_mins: number | null;
  position: number | null;
  joined_at: string;
  called_at: string | null;
  seated_at: string | null;
  left_at: string | null;
  table_id: string | null;
}

export interface Order {
  id: string;
  queue_entry_id: string;
  restaurant_id: string;
  status: OrderStatus;
  scheduled_fire_at: string | null;
  total_amount: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  menu_item_id: string;
  item_name: string;
  item_price: number;
  prep_time_mins: number;
  quantity: number;
  special_instructions: string | null;
}

// Joined types used in UI
export interface OrderWithItems extends Order {
  order_items: OrderItem[];
  queue_entry?: QueueEntry;
}

export interface MenuItemWithCategory extends MenuItem {
  menu_categories?: MenuCategory;
}

// Cart (client-side only, not persisted until confirmed)
export interface CartItem {
  menuItem: MenuItem;
  quantity: number;
  specialInstructions?: string;
}
