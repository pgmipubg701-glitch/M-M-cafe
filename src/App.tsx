import { useState } from 'react';
import type { StaffSessionUser } from './types.ts';
import { CustomerMenu } from './components/CustomerMenu.tsx';
import { StaffPortal } from './components/StaffPortal.tsx';

export interface StaffSessionState {
  token: string;
  user: StaffSessionUser;
}

export default function App() {
  const [view, setView] = useState<'customer' | 'staff'>(() => {
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/staff')) {
      return 'staff';
    }
    return 'customer';
  });

  // Held in React memory only (never localStorage/sessionStorage) so staff can
  // switch between QR Menu and Staff Portal without losing their active session.
  const [staffSession, setStaffSession] = useState<StaffSessionState | null>(null);

  if (view === 'staff') {
    return (
      <StaffPortal
        session={staffSession}
        onAuthenticated={(nextSession) => setStaffSession(nextSession)}
        onSignOut={() => setStaffSession(null)}
        onBackToMenu={() => setView('customer')}
      />
    );
  }

  return <CustomerMenu onOpenStaffPortal={() => setView('staff')} />;
}
