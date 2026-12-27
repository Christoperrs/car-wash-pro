import React, { useCallback, useEffect, useState } from 'react';
import { Car, Clock, DollarSign, SquarePen, Trash2 } from 'lucide-react';

interface ServiceItem {
  id: number;
  category: 'package' | 'addon';
  name: string;
  description: string;
  duration: string;
  price: number;
  available: boolean;
}

export function ServicesPage() {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'package' | 'addon'>('all');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<ServiceItem | null>(null);
  const [form, setForm] = useState({
    category: 'package' as 'package' | 'addon',
    name: '',
    description: '',
    duration: '',
    price: '',
  });

  const loadServices = useCallback(async () => {
    const qs = categoryFilter === 'all' ? 'all=true' : `all=true&category=${categoryFilter}`;
    const res = await fetch(`/api/services?${qs}`, { credentials: 'include' });
    if (res.ok) {
      const data = (await res.json()) as { services: ServiceItem[] };
      setServices(data.services);
    }
  }, [categoryFilter]);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  const toggleAvailable = async (svc: ServiceItem) => {
    const res = await fetch(`/api/services/${svc.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ available: !svc.available }),
    });
    if (res.ok) {
      setServices((prev) =>
        prev.map((s) => (s.id === svc.id ? { ...s, available: !s.available } : s))
      );
    }
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/services/${id}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (res.ok) {
      setServices((prev) => prev.filter((s) => s.id !== id));
    }
  };

  const openAdd = () => {
    setEditing(null);
    setForm({ category: 'package', name: '', description: '', duration: '', price: '' });
    setShowModal(true);
  };

  const openEdit = (svc: ServiceItem) => {
    setEditing(svc);
    setForm({
      category: svc.category || 'package',
      name: svc.name,
      description: svc.description,
      duration: svc.duration,
      price: String(svc.price),
    });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = editing ? `/api/services/${editing.id}` : '/api/services';
    const method = editing ? 'PATCH' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        category: form.category,
        name: form.name,
        description: form.description,
        duration: form.duration,
        price: Number(form.price),
      }),
    });
    if (res.ok) {
      setShowModal(false);
      await loadServices();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h1 className="text-2xl font-bold text-gray-800">Services &amp; Add-ons</h1>
        <div className="flex gap-2">
          {(['all', 'package', 'addon'] as const).map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded-lg text-sm capitalize border ${
                categoryFilter === cat
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-gray-700'
              }`}
            >
              {cat === 'all' ? 'All' : cat === 'package' ? 'Packages' : 'Add-ons'}
            </button>
          ))}
          <button
            onClick={openAdd}
            className="bg-blue-600 text-white px-4 py-1.5 rounded-lg hover:bg-blue-700 text-sm"
          >
            Add Service
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {services.map((svc) => (
          <div key={svc.id} className="bg-white rounded-lg shadow-lg overflow-hidden">
            <div className="p-6">
              <div className="flex justify-between items-start">
                <div>
                  <span
                    className={`inline-block text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full mb-1 ${
                      svc.category === 'addon'
                        ? 'bg-purple-100 text-purple-700'
                        : 'bg-blue-100 text-blue-700'
                    }`}
                  >
                    {svc.category || 'package'}
                  </span>
                  <div className="flex items-center">
                    <Car className="h-5 w-5 text-blue-600 mr-2" />
                    <h3 className="text-lg font-semibold text-gray-900">{svc.name}</h3>
                  </div>
                </div>
                <div className="flex space-x-2">
                  <button
                    onClick={() => openEdit(svc)}
                    className="text-gray-400 hover:text-blue-600"
                  >
                    <SquarePen className="h-5 w-5" />
                  </button>
                  <button
                    onClick={() => void handleDelete(svc.id)}
                    className="text-gray-400 hover:text-red-600"
                  >
                    <Trash2 className="h-5 w-5" />
                  </button>
                </div>
              </div>
              <p className="mt-3 text-sm text-gray-600">{svc.description}</p>
              <div className="mt-5 flex items-center justify-between">
                <div className="flex items-center text-sm text-gray-700">
                  <Clock className="h-4 w-4 mr-1.5" />
                  <span>{svc.duration}</span>
                </div>
                <div className="flex items-center text-gray-900">
                  <DollarSign className="h-4 w-4 mr-0.5" />
                  <span className="text-lg font-semibold">{svc.price.toFixed(2)}</span>
                </div>
              </div>
              <div className="mt-4 pt-3 border-t">
                <label className="flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={svc.available}
                    onChange={() => void toggleAvailable(svc)}
                    className="rounded border-gray-300 text-blue-600"
                  />
                  <span className="ml-2 text-sm text-gray-600">Available</span>
                </label>
              </div>
            </div>
          </div>
        ))}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
          <form onSubmit={handleSubmit} className="bg-white rounded-lg p-6 w-full max-w-md space-y-4">
            <h2 className="text-xl font-bold">{editing ? 'Edit Service' : 'Add Service'}</h2>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value as 'package' | 'addon' })}
              className="w-full border rounded p-2"
            >
              <option value="package">Main Wash Package</option>
              <option value="addon">Optional Add-on</option>
            </select>
            <input
              type="text"
              placeholder="Service Name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full border rounded p-2"
            />
            <textarea
              placeholder="Description"
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full border rounded p-2"
              rows={3}
            />
            <input
              type="text"
              placeholder="Duration (e.g. 45 mins)"
              required
              value={form.duration}
              onChange={(e) => setForm({ ...form, duration: e.target.value })}
              className="w-full border rounded p-2"
            />
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="Price"
              required
              value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
              className="w-full border rounded p-2"
            />
            <div className="flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 bg-gray-200 rounded"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
