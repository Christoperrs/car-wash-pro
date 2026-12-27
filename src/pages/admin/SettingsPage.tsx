import React, { useCallback, useEffect, useState } from 'react';
import { Building2, MapPin, ShieldCheck, Users } from 'lucide-react';
import { useAuth, type UserRole } from '../../context/AuthContext';

interface SettingsForm {
  businessName: string;
  address: string;
  phone: string;
  currency: 'USD' | 'IDR' | 'EUR' | 'SGD';
  taxRate: number;
  openTime: string;
  closeTime: string;
  maxBaysPerSlot: number;
}

interface Branch {
  id: number;
  code: string;
  name: string;
  address: string;
  phone: string;
  openTime: string;
  closeTime: string;
  maxBaysPerSlot: number;
  active: boolean;
}

interface TeamMember {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  lastLoginAt: string | null;
}

export function SettingsPage() {
  const { user, refreshSession } = useAuth();
  const isOwner = user?.role === 'owner';
  const canManageBusiness = user?.role === 'owner' || user?.role === 'manager';

  const [tab, setTab] = useState<'business' | 'branches' | 'team' | 'security'>(
    canManageBusiness ? 'business' : 'security'
  );
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const [form, setForm] = useState<SettingsForm>({
    businessName: '',
    address: '',
    phone: '',
    currency: 'USD',
    taxRate: 0,
    openTime: '08:00',
    closeTime: '18:00',
    maxBaysPerSlot: 3,
  });

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchForm, setBranchForm] = useState({
    code: '',
    name: '',
    address: '',
    phone: '',
    openTime: '08:00',
    closeTime: '18:00',
    maxBaysPerSlot: '3',
  });

  const [team, setTeam] = useState<TeamMember[]>([]);
  const [teamForm, setTeamForm] = useState({
    name: '',
    email: '',
    role: 'cashier' as UserRole,
    password: '',
  });

  const [pwForm, setPwForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const loadAll = useCallback(async () => {
    fetch('/api/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { settings?: SettingsForm } | null) => {
        if (d?.settings) setForm(d.settings);
      })
      .catch(() => {});

    if (canManageBusiness) {
      fetch('/api/branches?all=true', { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { branches?: Branch[] } | null) => {
          if (d?.branches) setBranches(d.branches);
        })
        .catch(() => {});
    }

    if (isOwner) {
      fetch('/api/team', { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { members?: TeamMember[] } | null) => {
          if (d?.members) setTeam(d.members);
        })
        .catch(() => {});
    }
  }, [canManageBusiness, isOwner]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const flash = (okMsg: string) => {
    setError('');
    setMsg(okMsg);
  };

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(form),
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(d.error || 'Failed to save settings');
      return;
    }
    await refreshSession();
    flash('Business settings saved.');
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    const res = await fetch('/api/branches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        ...branchForm,
        maxBaysPerSlot: Number(branchForm.maxBaysPerSlot),
      }),
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(d.error || 'Failed to add branch');
      return;
    }
    setBranchForm({ code: '', name: '', address: '', phone: '', openTime: '08:00', closeTime: '18:00', maxBaysPerSlot: '3' });
    await loadAll();
    flash('Branch added.');
  };

  const handleAddTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    const res = await fetch('/api/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(teamForm),
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(d.error || 'Failed to add team member');
      return;
    }
    setTeamForm({ name: '', email: '', role: 'cashier', password: '' });
    await loadAll();
    flash('Team member created.');
  };

  const updateTeamMember = async (id: number, patch: { role?: UserRole; active?: boolean }) => {
    const res = await fetch(`/api/team/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      await loadAll();
      flash('Team member updated (active sessions revoked if role/status changed).');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        currentPassword: pwForm.currentPassword,
        newPassword: pwForm.newPassword,
      }),
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(d.error || 'Failed to change password');
      return;
    }
    setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    await refreshSession();
    flash('Password updated and other active sessions revoked.');
  };

  const tabClass = (active: boolean) =>
    `flex items-center px-4 py-2 text-sm font-medium rounded-lg ${
      active ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-100'
    }`;

  return (
    <div className="space-y-6 max-w-4xl">
      <h1 className="text-2xl font-bold text-gray-800">Workspace Settings</h1>

      <div className="flex flex-wrap gap-2">
        {canManageBusiness && (
          <button onClick={() => setTab('business')} className={tabClass(tab === 'business')}>
            <Building2 className="h-4 w-4 mr-1.5" /> Business
          </button>
        )}
        {canManageBusiness && (
          <button onClick={() => setTab('branches')} className={tabClass(tab === 'branches')}>
            <MapPin className="h-4 w-4 mr-1.5" /> Branches
          </button>
        )}
        {isOwner && (
          <button onClick={() => setTab('team')} className={tabClass(tab === 'team')}>
            <Users className="h-4 w-4 mr-1.5" /> Team &amp; RBAC
          </button>
        )}
        <button onClick={() => setTab('security')} className={tabClass(tab === 'security')}>
          <ShieldCheck className="h-4 w-4 mr-1.5" /> Security
        </button>
      </div>

      {msg && (
        <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-2 rounded text-sm">
          {msg}
        </div>
      )}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded text-sm">
          {error}
        </div>
      )}

      {tab === 'business' && canManageBusiness && (
        <form onSubmit={handleSaveBusiness} className="bg-white rounded-lg shadow p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Business Name</label>
              <input
                type="text"
                value={form.businessName}
                onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                className="w-full border rounded p-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full border rounded p-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Address</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full border rounded p-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Currency</label>
              <select
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value as SettingsForm['currency'] })}
                className="w-full border rounded p-2 text-sm"
              >
                <option value="USD">USD</option>
                <option value="IDR">IDR</option>
                <option value="SGD">SGD</option>
                <option value="EUR">EUR</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Tax Rate (%)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="50"
                value={form.taxRate}
                onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) })}
                className="w-full border rounded p-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Open Time</label>
              <input
                type="time"
                value={form.openTime}
                onChange={(e) => setForm({ ...form, openTime: e.target.value })}
                className="w-full border rounded p-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Close Time</label>
              <input
                type="time"
                value={form.closeTime}
                onChange={(e) => setForm({ ...form, closeTime: e.target.value })}
                className="w-full border rounded p-2 text-sm"
              />
            </div>
          </div>
          <button type="submit" className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 text-sm">
            Save Business Settings
          </button>
        </form>
      )}

      {tab === 'branches' && canManageBusiness && (
        <div className="space-y-4">
          <div className="bg-white rounded-lg shadow overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Code</th>
                  <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Name</th>
                  <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Hours</th>
                  <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Bays / Slot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {branches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-2 font-mono font-semibold">{b.code}</td>
                    <td className="px-4 py-2">
                      <div>{b.name}</div>
                      <div className="text-xs text-gray-500">{b.address}</div>
                    </td>
                    <td className="px-4 py-2">
                      {b.openTime} - {b.closeTime}
                    </td>
                    <td className="px-4 py-2">{b.maxBaysPerSlot}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form onSubmit={handleAddBranch} className="bg-white rounded-lg shadow p-6 space-y-3">
            <h2 className="font-semibold">Add New Branch</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                required
                placeholder="Code (e.g. SOUTH)"
                value={branchForm.code}
                onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value.toUpperCase() })}
                className="border rounded p-2 text-sm uppercase font-mono"
              />
              <input
                type="text"
                required
                placeholder="Branch Name"
                value={branchForm.name}
                onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                className="border rounded p-2 text-sm"
              />
              <input
                type="number"
                min="1"
                max="50"
                required
                placeholder="Max Bays"
                value={branchForm.maxBaysPerSlot}
                onChange={(e) => setBranchForm({ ...branchForm, maxBaysPerSlot: e.target.value })}
                className="border rounded p-2 text-sm"
              />
            </div>
            <input
              type="text"
              placeholder="Address"
              value={branchForm.address}
              onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
              className="w-full border rounded p-2 text-sm"
            />
            <button type="submit" className="bg-blue-600 text-white px-5 py-2 rounded-lg text-sm">
              Create Branch
            </button>
          </form>
        </div>
      )}

      {tab === 'team' && isOwner && (
        <div className="space-y-4">
          <div className="bg-white rounded-lg shadow overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">User</th>
                  <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Role</th>
                  <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {team.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2">
                      <div className="font-medium">{m.name}</div>
                      <div className="text-xs text-gray-500">{m.email}</div>
                    </td>
                    <td className="px-4 py-2">
                      <select
                        value={m.role}
                        onChange={(e) => void updateTeamMember(m.id, { role: e.target.value as UserRole })}
                        className="border rounded px-2 py-1 text-xs uppercase"
                      >
                        <option value="owner">owner</option>
                        <option value="manager">manager</option>
                        <option value="cashier">cashier</option>
                        <option value="washer">washer</option>
                      </select>
                    </td>
                    <td className="px-4 py-2">
                      <label className="flex items-center space-x-2 text-xs">
                        <input
                          type="checkbox"
                          checked={m.active}
                          disabled={m.id === user?.id}
                          onChange={() => void updateTeamMember(m.id, { active: !m.active })}
                        />
                        <span>{m.active ? 'Active' : 'Suspended'}</span>
                      </label>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form onSubmit={handleAddTeam} className="bg-white rounded-lg shadow p-6 space-y-3">
            <h2 className="font-semibold">Add Team Member</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="Full Name"
                value={teamForm.name}
                onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })}
                className="border rounded p-2 text-sm"
              />
              <input
                type="email"
                required
                placeholder="Email"
                value={teamForm.email}
                onChange={(e) => setTeamForm({ ...teamForm, email: e.target.value })}
                className="border rounded p-2 text-sm"
              />
              <select
                value={teamForm.role}
                onChange={(e) => setTeamForm({ ...teamForm, role: e.target.value as UserRole })}
                className="border rounded p-2 text-sm"
              >
                <option value="manager">Manager</option>
                <option value="cashier">Cashier</option>
                <option value="washer">Washer</option>
                <option value="owner">Owner</option>
              </select>
              <input
                type="password"
                required
                placeholder="Strong temp password (10+ chars)"
                value={teamForm.password}
                onChange={(e) => setTeamForm({ ...teamForm, password: e.target.value })}
                className="border rounded p-2 text-sm"
              />
            </div>
            <button type="submit" className="bg-blue-600 text-white px-5 py-2 rounded-lg text-sm">
              Create Team User
            </button>
          </form>
        </div>
      )}

      {tab === 'security' && (
        <form onSubmit={handleChangePassword} className="bg-white rounded-lg shadow p-6 space-y-4 max-w-md">
          <h2 className="font-semibold text-lg">Change Account Password</h2>
          <p className="text-xs text-gray-500">
            Requires current password and at least 10 characters with uppercase, lowercase, and a
            digit. Other active sessions will be revoked automatically.
          </p>
          <input
            type="password"
            required
            placeholder="Current password"
            value={pwForm.currentPassword}
            onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
            className="w-full border rounded p-2 text-sm"
          />
          <input
            type="password"
            required
            placeholder="New password"
            value={pwForm.newPassword}
            onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
            className="w-full border rounded p-2 text-sm"
          />
          <input
            type="password"
            required
            placeholder="Confirm new password"
            value={pwForm.confirmPassword}
            onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
            className="w-full border rounded p-2 text-sm"
          />
          <button type="submit" className="bg-blue-600 text-white px-5 py-2 rounded-lg text-sm">
            Update Password
          </button>
        </form>
      )}
    </div>
  );
}
