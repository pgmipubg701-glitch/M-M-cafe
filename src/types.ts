export type StaffRole = 'Owner' | 'Manager' | 'Chef' | 'Cashier' | 'Waiter';

export type MenuCategory = 'Food' | 'Drinks' | 'Desserts';

export type DishBadge = 'Hot Sale' | 'Must Try' | 'Seasonal';

export interface MenuItem {
  id: number;
  name: string;
  category: MenuCategory;
  subcategory: string;
  description: string;
  priceInr: number;
  badge?: DishBadge | null;
  isJainAvailable: boolean;
  isVegan: boolean;
  prepMins: number;
  imageUrl: string | null;
  available: boolean;
  sortOrder: number;
}

export type TableStatus = 'Available' | 'Occupied' | 'Billing' | 'Reserved';

export interface RestaurantTable {
  tableNumber: number;
  label: string;
  seats: number;
  status: TableStatus;
  guestCount: number;
  waiterName: string | null;
  updatedAt: string;
}

export type OrderStatus = 'New' | 'Preparing' | 'Ready' | 'Served' | 'Paid' | 'Cancelled';

export interface OrderItem {
  menuItemId: number;
  name: string;
  category: MenuCategory;
  priceInr: number;
  quantity: number;
  notes?: string;
}

export interface KitchenOrder {
  id: number;
  tableNumber: number;
  status: OrderStatus;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  waiterName: string | null;
  notes: string;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

export type CallType = 'Waiter' | 'Bill';
export type CallStatus = 'Open' | 'Acknowledged' | 'Resolved';

export interface TableCall {
  id: number;
  tableNumber: number;
  callType: CallType;
  status: CallStatus;
  assignedWaiter: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export type PaymentMethod = 'Cash' | 'UPI' | 'Card' | 'Credit' | 'Pending' | 'Payment Failed';
export type PaymentStatus = 'Paid' | 'Pending' | 'Payment Failed';

export interface BillRecord {
  id: number;
  invoiceNumber: string;
  tableNumber: number;
  orderIds: number[];
  subtotal: number;
  discountAmount: number;
  parcelCharge: number;
  gstAmount: number;
  totalAmount: number;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  customerName: string;
  customerPhone: string;
  cashierName: string;
  items: OrderItem[];
  createdAt: string;
}

export interface ExpenseRecord {
  id: number;
  title: string;
  category: string;
  amount: number;
  paymentMode: string;
  recordedBy: string;
  expenseDate: string;
  createdAt: string;
}

export interface InventoryItem {
  id: number;
  name: string;
  unit: string;
  quantity: number;
  minThreshold: number;
  costPerUnit: number;
  supplier: string;
  updatedAt: string;
}

export interface StaffMember {
  id: number;
  name: string;
  role: StaffRole;
  active: boolean;
  phone: string;
  shift: string;
  createdAt: string;
}

export interface CustomerRecord {
  id: number;
  name: string;
  phone: string;
  email: string;
  visits: number;
  totalSpent: number;
  notes: string;
  lastVisit: string;
  createdAt: string;
}

export type ReservationStatus = 'Confirmed' | 'Seated' | 'Completed' | 'Cancelled';

export interface ReservationRecord {
  id: number;
  customerName: string;
  customerPhone: string;
  partySize: number;
  tableNumber: number | null;
  reservationTime: string;
  status: ReservationStatus;
  notes: string;
  createdAt: string;
}

export type EventInquiryStatus = 'New' | 'Contacted' | 'Booked';

export interface EventInquiry {
  id: number;
  eventType: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  guestCount: number;
  eventDate: string;
  notes: string;
  status: EventInquiryStatus;
  createdAt: string;
}

export interface StaffSessionUser {
  id: number;
  name: string;
  role: StaffRole;
}
