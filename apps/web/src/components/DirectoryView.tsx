import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, Mail, Phone, Building2, Plus, Check, X, Pencil } from 'lucide-react';
import type { Customer, UserRole } from '@tankerpilot/shared';
import { api } from '../api/client';

export function DirectoryView({ role }: { role: UserRole }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['directory'], queryFn: api.getDirectory });

  const [editingCustId, setEditingCustId] = useState<string | null>(null);
  const [custDraft, setCustDraft] = useState<Partial<Customer>>({});

  const [editingDrvId, setEditingDrvId] = useState<string | null>(null);
  const [drvDraft, setDrvDraft] = useState<{ name?: string; email?: string; status?: 'ACTIVE' | 'OFF_DUTY'; licenseExpiry?: string }>({});

  const [showNewDriver, setShowNewDriver] = useState(false);
  const [newDrvName, setNewDrvName] = useState('');
  const [newDrvEmail, setNewDrvEmail] = useState('');
  const [banner, setBanner] = useState<string | null>(null);

  const updateCustMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Partial<Customer> }) =>
      api.updateCustomer(id, payload),
    onSuccess: (res) => {
      setEditingCustId(null);
      setBanner(`Updated contact for ${res.customer.name} (${res.customer.contactEmail}).`);
      qc.invalidateQueries({ queryKey: ['directory'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const updateDrvMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { name?: string; email?: string; status?: 'ACTIVE' | 'OFF_DUTY'; licenseExpiry?: string } }) =>
      api.updateDriver(id, payload),
    onSuccess: (res) => {
      setEditingDrvId(null);
      setBanner(`Updated driver ${res.driver.name} (${res.driver.email}).`);
      qc.invalidateQueries({ queryKey: ['directory'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const createDrvMut = useMutation({
    mutationFn: () => api.createDriver({ name: newDrvName, email: newDrvEmail }),
    onSuccess: (res) => {
      setShowNewDriver(false);
      setNewDrvName('');
      setNewDrvEmail('');
      setBanner(`Added driver ${res.driver.name} (${res.driver.email}).`);
      qc.invalidateQueries({ queryKey: ['directory'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  if (isLoading || !data) {
    return <div className="text-sm text-[#6b6e65] animate-pulse">Loading customer &amp; driver directory...</div>;
  }

  return (
    <div className="space-y-6">
      {banner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 flex justify-between">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)} className="text-xs underline cursor-pointer">Dismiss</button>
        </div>
      )}

      <div className="rounded-xl exode-card p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#151515] flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#f54e00]" />
            Customers &amp; ETA Contacts ({data.customers.length})
          </h3>
          <p className="text-xs text-[#6b6e65]">
            Update real contact names and emails here — TankerPilot sends customer delivery ETAs to these addresses.
          </p>
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase tracking-wider text-[#6b6e65] border-b border-[#e2e4dc]">
              <tr>
                <th className="py-2">Company</th>
                <th>Contact Name</th>
                <th>ETA Email</th>
                <th>Phone</th>
                <th>Sites</th>
                <th>Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0e9]">
              {data.customers.map((c) => {
                const isEditing = editingCustId === c.id;
                const siteCount = data.sites.filter((s) => s.customerId === c.id).length;
                return (
                  <tr key={c.id} className="hover:bg-[#fafaf7]">
                    <td className="py-2.5 font-medium text-[#151515]">{c.name}</td>
                    <td>
                      {isEditing ? (
                        <input
                          value={custDraft.contactName ?? c.contactName}
                          onChange={(e) => setCustDraft({ ...custDraft, contactName: e.target.value })}
                          className="rounded border border-[#dcdfd6] bg-white px-2 py-1 text-xs w-36"
                        />
                      ) : (
                        <span className="text-[#4b4e47]">{c.contactName}</span>
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          type="email"
                          value={custDraft.contactEmail ?? c.contactEmail}
                          onChange={(e) => setCustDraft({ ...custDraft, contactEmail: e.target.value })}
                          className="rounded border border-[#dcdfd6] bg-white px-2 py-1 text-xs w-56"
                        />
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#4b4e47] font-mono">
                          <Mail className="w-3 h-3 text-[#8c8f85]" /> {c.contactEmail}
                        </span>
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          value={custDraft.contactPhone ?? c.contactPhone}
                          onChange={(e) => setCustDraft({ ...custDraft, contactPhone: e.target.value })}
                          className="rounded border border-[#dcdfd6] bg-white px-2 py-1 text-xs w-28"
                        />
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#6b6e65] font-mono">
                          <Phone className="w-3 h-3 text-[#8c8f85]" /> {c.contactPhone}
                        </span>
                      )}
                    </td>
                    <td className="font-mono text-[#6b6e65]">{siteCount}</td>
                    <td>
                      {isEditing ? (
                        <div className="flex gap-1">
                          <button
                            onClick={() => updateCustMut.mutate({ id: c.id, payload: custDraft })}
                            className="p-1 rounded bg-emerald-600 text-white cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setEditingCustId(null)}
                            className="p-1 rounded bg-[#efefe8] text-[#151515] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => {
                            setEditingCustId(c.id);
                            setCustDraft({
                              contactName: c.contactName,
                              contactEmail: c.contactEmail,
                              contactPhone: c.contactPhone,
                            });
                          }}
                          className="p-1 rounded hover:bg-[#efefe8] text-[#5c5f58] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl exode-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#151515] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#f54e00]" />
              Drivers Directory ({data.drivers.length})
            </h3>
            <p className="text-xs text-[#6b6e65]">
              Route manifests and weekly pay summaries are emailed to these driver addresses.
            </p>
          </div>
          {role === 'manager' && (
            <button
              onClick={() => setShowNewDriver((v) => !v)}
              className="exode-btn-primary rounded-xl px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Add Driver
            </button>
          )}
        </div>

        {showNewDriver && (
          <div className="rounded-xl border border-[#e2e4dc] bg-[#f8f9f5] p-3 flex flex-wrap gap-2 items-center">
            <input
              placeholder="Full Name"
              value={newDrvName}
              onChange={(e) => setNewDrvName(e.target.value)}
              className="rounded-lg border border-[#dcdfd6] bg-white px-3 py-1.5 text-xs"
            />
            <input
              placeholder="Driver Email"
              type="email"
              value={newDrvEmail}
              onChange={(e) => setNewDrvEmail(e.target.value)}
              className="rounded-lg border border-[#dcdfd6] bg-white px-3 py-1.5 text-xs w-60"
            />
            <button
              disabled={!newDrvName || !newDrvEmail || createDrvMut.isPending}
              onClick={() => createDrvMut.mutate()}
              className="rounded-lg bg-emerald-600 text-white px-3 py-1.5 text-xs font-medium disabled:opacity-40 cursor-pointer"
            >
              Save Driver
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase tracking-wider text-[#6b6e65] border-b border-[#e2e4dc]">
              <tr>
                <th className="py-2">Driver Name</th>
                <th>Manifest &amp; Pay Email</th>
                <th>Status</th>
                <th>CDL Expiry</th>
                <th>Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef0e9]">
              {data.drivers.map((d) => {
                const isEditing = editingDrvId === d.id;
                return (
                  <tr key={d.id} className="hover:bg-[#fafaf7]">
                    <td className="py-2.5 font-medium text-[#151515]">
                      {isEditing ? (
                        <input
                          value={drvDraft.name ?? d.name}
                          onChange={(e) => setDrvDraft({ ...drvDraft, name: e.target.value })}
                          className="rounded border border-[#dcdfd6] bg-white px-2 py-1 text-xs"
                        />
                      ) : (
                        d.name
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          type="email"
                          value={drvDraft.email ?? d.email}
                          onChange={(e) => setDrvDraft({ ...drvDraft, email: e.target.value })}
                          className="rounded border border-[#dcdfd6] bg-white px-2 py-1 text-xs w-56"
                        />
                      ) : (
                        <span className="font-mono text-[#4b4e47]">{d.email}</span>
                      )}
                    </td>
                    <td>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${d.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-[#f3f4ef] text-[#5c5f58] border-[#dcdfd6]'}`}>
                        {d.status === 'ACTIVE' ? 'Active' : 'Off Duty'}
                      </span>
                    </td>
                    <td className="font-mono text-[#6b6e65]">{d.licenseExpiry}</td>
                    <td>
                      {isEditing ? (
                        <div className="flex gap-1">
                          <button
                            onClick={() => updateDrvMut.mutate({ id: d.id, payload: drvDraft })}
                            className="p-1 rounded bg-emerald-600 text-white cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setEditingDrvId(null)}
                            className="p-1 rounded bg-[#efefe8] text-[#151515] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => {
                            setEditingDrvId(d.id);
                            setDrvDraft({ name: d.name, email: d.email, status: d.status });
                          }}
                          className="p-1 rounded hover:bg-[#efefe8] text-[#5c5f58] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
