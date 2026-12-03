import type {
  CustomerRecord,
  ExpenseRecord,
  InventoryItem,
  MenuItem,
  ReservationRecord,
  RestaurantTable,
  StaffRole,
} from '../src/types.ts';

import { APPROVED_MENU_VERSION, FULL_215_MENU } from '../src/data/menuCatalog.ts';

export { APPROVED_MENU_VERSION };
export const SEED_MENU_ITEMS: MenuItem[] = FULL_215_MENU;

export const SEED_TABLES: RestaurantTable[] = Array.from({ length: 12 }, (_, idx) => {
  const num = idx + 1;
  const seats = num <= 4 ? 2 : num <= 9 ? 4 : 6;
  return {
    tableNumber: num,
    label: `Table ${num}`,
    seats,
    status: 'Available',
    guestCount: 0,
    waiterName: null,
    updatedAt: new Date().toISOString(),
  };
});

export const STAFF_PASSCODES_VERSION = 'panel-passcodes-v3';

export const SEED_STAFF_ROSTER: Array<{
  name: string;
  role: StaffRole;
  phone: string;
  shift: string;
  initialPinHash: string;
}> = [
  {
    name: 'Meera Kapoor',
    role: 'Owner',
    phone: '+91 98201 44100',
    shift: 'Full Day',
    initialPinHash:
      'da0f45f96caef73c81e3d9084d35f6ae:326cdd0aebf6c0f83c24d239943847470dd355e3679475d48d1e3f6806c40ca00e6140c213b75d49090e6025c2e9dfa9937dc711dd98d70b41b2760213f3be86',
  },
  {
    name: 'Arjun Deshmukh',
    role: 'Manager',
    phone: '+91 98201 44102',
    shift: 'Morning & Evening',
    initialPinHash:
      'f27efebb6efb8fc29e151909085cda40:a7cc74f405f22ee8b7e3751bcb0edaafe6f93cc9558b19bd8d9020bc92823fd18be68cf482629d9429603befd893ad73701009ee08276b5b92abf4beb791fd76',
  },
  {
    name: 'Chef Raghav Nair',
    role: 'Chef',
    phone: '+91 98201 44105',
    shift: 'Kitchen Main',
    initialPinHash:
      'd694b6c6770a661fc5f1d3c71d88b8b1:bf32ddc468188953b63c82deedc87528c2f80238837b5ea5163ae37f3cddf83274c133186b956c94bd00652af4f45caed31c14a596a7fc002376186f5f2c4fbc',
  },
  {
    name: 'Kavita Iyer',
    role: 'Cashier',
    phone: '+91 98201 44108',
    shift: '10:00 – 22:00',
    initialPinHash:
      '7ac8a716664b373e6d2e1f30799ae998:f348f92aad05c089a125d19a8bac0ebb4fccdf6e263c3f83b2ed06ad49029df66161b70eb81603d977de7737e093358609adc5aba816df95d009e327c3586c43',
  },
  {
    name: 'Rohan Kulkarni',
    role: 'Waiter',
    phone: '+91 98201 44110',
    shift: 'Floor Tables 1–6',
    initialPinHash:
      'b50b573312bc7236076f4d013ae2bd3b:c3b5e581d72796c944efcd6dabcae53d09fd0e719cf0143fcfec3d0d4756740017661aa2c48f8823b9383eaa14059551702611de62deb547b8e044127bd8a70f',
  },
  {
    name: 'Ananya Verma',
    role: 'Waiter',
    phone: '+91 98201 44112',
    shift: 'Floor Tables 7–12',
    initialPinHash:
      'b50b573312bc7236076f4d013ae2bd3b:c3b5e581d72796c944efcd6dabcae53d09fd0e719cf0143fcfec3d0d4756740017661aa2c48f8823b9383eaa14059551702611de62deb547b8e044127bd8a70f',
  },
];

export const SEED_INVENTORY: Omit<InventoryItem, 'id' | 'updatedAt'>[] = [
  { name: 'Fresh Artisanal Paneer', unit: 'kg', quantity: 14.5, minThreshold: 6, costPerUnit: 420, supplier: 'Sahyadri Dairy' },
  { name: 'Kashmiri Saffron Strands', unit: 'g', quantity: 18, minThreshold: 25, costPerUnit: 340, supplier: 'Pampore Botanicals' },
  { name: 'Arborio Risotto Rice', unit: 'kg', quantity: 9, minThreshold: 5, costPerUnit: 310, supplier: 'Bistro Pantry Co.' },
  { name: 'Iranian Green Pistachios', unit: 'kg', quantity: 2.2, minThreshold: 3, costPerUnit: 1450, supplier: 'Dry Fruit Guild' },
  { name: 'Single-Origin Cold Brew Beans', unit: 'kg', quantity: 8.5, minThreshold: 4, costPerUnit: 890, supplier: 'Chikmagalur Roasters' },
  { name: 'English Cucumber & Fresh Mint', unit: 'kg', quantity: 6.0, minThreshold: 3, costPerUnit: 120, supplier: 'Greenhouse Farms' },
  { name: '70% Belgian Dark Couverture', unit: 'kg', quantity: 4.5, minThreshold: 2.5, costPerUnit: 1180, supplier: 'Patisserie Supply' },
];

export const SEED_EXPENSES: Omit<ExpenseRecord, 'id' | 'createdAt'>[] = [
  { title: 'Morning Fresh Produce & Herbs', category: 'Ingredients', amount: 3450, paymentMode: 'UPI', recordedBy: 'Arjun Deshmukh', expenseDate: new Date().toISOString().slice(0, 10) },
  { title: 'Sahyadri Farm Dairy & Paneer Supply', category: 'Dairy', amount: 4200, paymentMode: 'Bank Transfer', recordedBy: 'Meera Kapoor', expenseDate: new Date().toISOString().slice(0, 10) },
  { title: 'Eco Kraft Takeaway Packaging', category: 'Packaging', amount: 1180, paymentMode: 'Cash', recordedBy: 'Kavita Iyer', expenseDate: new Date().toISOString().slice(0, 10) },
];

export const SEED_CUSTOMERS: Omit<CustomerRecord, 'id' | 'createdAt'>[] = [
  { name: 'Devika Sharma', phone: '+91 98112 33001', email: 'devika.s@example.com', visits: 7, totalSpent: 11420, notes: 'Prefers Jain preparation & corner Table 4', lastVisit: new Date().toISOString().slice(0, 10) },
  { name: 'Siddharth Mehta', phone: '+91 98223 77890', email: 'sid.mehta@example.com', visits: 4, totalSpent: 6890, notes: 'Regular coffee & patisserie guest', lastVisit: new Date().toISOString().slice(0, 10) },
  { name: 'Nandini Rao', phone: '+91 98450 91234', email: 'nandini.rao@example.com', visits: 3, totalSpent: 5210, notes: 'Vegan menu preference', lastVisit: new Date().toISOString().slice(0, 10) },
];

export const SEED_RESERVATIONS: Omit<ReservationRecord, 'id' | 'createdAt'>[] = [
  {
    customerName: 'Devika Sharma',
    customerPhone: '+91 98112 33001',
    partySize: 4,
    tableNumber: 5,
    reservationTime: `${new Date().toISOString().slice(0, 10)} 19:30`,
    status: 'Confirmed',
    notes: 'Jain menu requested',
  },
  {
    customerName: 'Vikramaditya Joshi',
    customerPhone: '+91 99001 55412',
    partySize: 6,
    tableNumber: 10,
    reservationTime: `${new Date().toISOString().slice(0, 10)} 20:30`,
    status: 'Confirmed',
    notes: 'Anniversary dinner — quiet window table',
  },
];
