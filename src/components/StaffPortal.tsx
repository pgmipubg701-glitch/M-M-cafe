import { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import type { StaffRole, StaffSessionUser } from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { ChefWorkspace } from './workspaces/ChefWorkspace.tsx';
import { WaiterWorkspace } from './workspaces/WaiterWorkspace.tsx';
import { CashierWorkspace } from './workspaces/CashierWorkspace.tsx';
import { AdminWorkspace } from './workspaces/AdminWorkspace.tsx';

interface StaffPortalProps {
  session: { token: string; user: StaffSessionUser } | null;
  onAuthenticated: (session: { token: string; user: StaffSessionUser }) => void;
  onSignOut: () => void;
  onBackToMenu: () => void;
}

interface RosterEntry {
  id: number;
  name: string;
  role: StaffRole;
  hasPasscode?: boolean;
}

const ROLE_ORDER: StaffRole[] = ['Owner', 'Manager', 'Chef', 'Cashier', 'Waiter'];

export function StaffPortal({ session, onAuthenticated, onSignOut, onBackToMenu }: StaffPortalProps) {
  const token = session?.token ?? null;
  const user = session?.user ?? null;

  const [claimed, setClaimed] = useState<boolean>(true);
  const [roster, setRoster] = useState<RosterEntry[]>([]);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [selectedRole, setSelectedRole] = useState<StaffRole>('Owner');
  const [selectedStaffId, setSelectedStaffId] = useState<number>(1);
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAuthStatus = async () => {
    try {
      const res = await apiRequest<{
        claimed: boolean;
        envConfigured: boolean;
        roster: RosterEntry[];
      }>('/api/staff/auth/status');
      setClaimed(res.claimed);
      setRoster(res.roster);
      const firstForRole = res.roster.find((r) => r.role === selectedRole) ?? res.roster[0];
      if (firstForRole) {
        setSelectedRole(firstForRole.role);
        setSelectedStaffId(firstForRole.id);
      }
    } catch {
      setAuthError('Unable to reach staff authentication service.');
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadAuthStatus();
  }, []);

  const roleFilteredStaff = roster.filter((r) => r.role === selectedRole);
  const selectedMember = roleFilteredStaff.find((r) => r.id === selectedStaffId) ?? roleFilteredStaff[0];

  const handleRoleSelect = (role: StaffRole) => {
    setSelectedRole(role);
    const match = roster.find((r) => r.role === role);
    if (match) setSelectedStaffId(match.id);
    setAuthError('');
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setAuthError('');
    try {
      const endpoint = claimed ? '/api/staff/auth/login' : '/api/staff/auth/claim';
      const res = await apiRequest<{ token: string; user: StaffSessionUser }>(endpoint, {
        method: 'POST',
        body: {
          staffId: selectedStaffId,
          passcode,
        },
      });
      onAuthenticated({ token: res.token, user: res.user });
      setPasscode('');
      setClaimed(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = () => {
    onSignOut();
    setPasscode('');
    loadAuthStatus();
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#FBFAF7] text-[#26342E]">
      {/* Quiet Bistro Sticky Top Bar */}
      <header className="no-print sticky top-0 z-30 border-b border-[#E7E5DF] bg-[#FBFAF7]/95 backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={onBackToMenu}
            className="flex min-w-0 items-center gap-3 text-left"
          >
            <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-[#47725E] font-display text-lg font-semibold text-[#FBFAF7]">
              M
            </span>
            <div className="min-w-0 leading-tight">
              <span className="block truncate font-display text-base font-semibold tracking-tight text-[#26342E] sm:text-lg">
                M&amp;M Restro Cafe
              </span>
              <span className="block truncate text-xs font-medium text-[#47725E]">
                {user ? `${user.role} · ${user.name}` : 'Staff Operations Portal'}
              </span>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={onBackToMenu}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E7E5DF] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#26342E] whitespace-nowrap shrink-0 transition-colors hover:border-[#47725E] hover:text-[#345646]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              QR Menu
            </button>
            {user && (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F3EC] px-4 py-2 text-xs font-semibold text-[#26342E] whitespace-nowrap shrink-0 transition-colors hover:bg-[#F6EBE5] hover:text-[#B43F3B]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Switch Role
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
        {!token || !user ? (
          <div className="bistro-card mx-auto mt-4 w-full max-w-lg p-6 sm:p-9">
            <div className="flex flex-wrap items-center gap-3.5 border-b border-[#E7E5DF] pb-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E8F0EB] text-[#345646]">
                {claimed ? <KeyRound className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
              </div>
              <div className="min-w-0">
                <p className="bistro-eyebrow">
                  {claimed ? 'Role-Separated Access' : 'First-Run Workspace Setup'}
                </p>
                <h1 className="mt-0.5 font-display text-2xl font-semibold text-[#26342E]">
                  {claimed ? 'Staff Workspace Sign-In' : 'Claim Initial Staff Passcode'}
                </h1>
              </div>
            </div>

            {!claimed && (
              <p className="mt-4 rounded-[12px] border border-[#E7E5DF] bg-[#E8F0EB] px-4 py-3 text-xs leading-relaxed text-[#345646]">
                Choose your initial workspace passcode below (4+ characters). This secures all five staff roles (Owner, Manager, Chef, Cashier, Waiter) so you can sign into any workspace right away.
              </p>
            )}

            {loadingStatus ? (
              <p className="py-8 text-sm text-[#718078]">Checking staff roster...</p>
            ) : (
              <form onSubmit={handleAuthSubmit} className="mt-5 space-y-5">
                <div>
                  <label className="bistro-eyebrow block">Select Role</label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {ROLE_ORDER.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => handleRoleSelect(r)}
                        className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                          selectedRole === r
                            ? 'bg-[#47725E] text-[#FFFFFF]'
                            : 'bg-[#F5F3EC] text-[#718078] hover:text-[#26342E]'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="staff-member-select" className="bistro-eyebrow block">
                    Staff Member ({selectedRole})
                  </label>
                  <select
                    id="staff-member-select"
                    value={selectedStaffId}
                    onChange={(e) => setSelectedStaffId(Number(e.target.value))}
                    className="mt-1.5 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3.5 py-2.5 text-sm text-[#26342E] focus:border-[#47725E] focus:bg-[#FFFFFF] focus:outline-none"
                  >
                    {roleFilteredStaff.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name} ({member.role})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="staff-passcode" className="bistro-eyebrow block">
                    {claimed ? 'Staff Passcode' : 'Create Initial Workspace Passcode'}
                  </label>
                  <input
                    id="staff-passcode"
                    required
                    type="password"
                    minLength={4}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder={claimed ? 'Enter passcode' : 'Minimum 4 characters'}
                    className="mt-1.5 w-full rounded-[12px] border border-[#E7E5DF] bg-[#FBFAF7] px-3.5 py-2.5 text-sm text-[#26342E] focus:border-[#47725E] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>

                {claimed && selectedMember && selectedMember.hasPasscode === false && (
                  <p className="rounded-[12px] border border-[#E7E5DF] bg-[#F9F1E4] px-4 py-2.5 text-xs leading-relaxed text-[#8C6200]">
                    No passcode is currently set for {selectedMember.name} ({selectedMember.role}). Sign in as Owner or Manager to assign a passcode in Staff Manager.
                  </p>
                )}

                {authError && (
                  <p className="rounded-[12px] bg-[#F6EBE5] px-4 py-2.5 text-xs font-medium text-[#B43F3B]">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-[12px] bg-[#47725E] py-3.5 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#345646] disabled:opacity-50"
                >
                  {submitting
                    ? 'Verifying...'
                    : claimed
                    ? `Enter ${selectedRole} Workspace`
                    : `Save Passcode & Enter ${selectedRole} Workspace`}
                </button>
              </form>
            )}
          </div>
        ) : (
          <div>
            {user.role === 'Chef' && <ChefWorkspace token={token} staffName={user.name} />}
            {user.role === 'Waiter' && <WaiterWorkspace token={token} staffName={user.name} />}
            {user.role === 'Cashier' && <CashierWorkspace token={token} staffName={user.name} />}
            {(user.role === 'Manager' || user.role === 'Owner') && (
              <AdminWorkspace token={token} role={user.role} staffName={user.name} />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
