import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, Boxes, Plus } from 'lucide-react';

interface InventoryItem {
  id: number;
  sku: string;
  name: string;
  category: string;
  unit: string;
  stock: number;
  minStock: number;
  unitCost: number;
  branchName: string;
  lowStock: boolean;
}

interface Movement {
  id: number;
  itemName: string;
  unit: string;
  movementType: 'in' | 'out' | 'adjustment';
  quantity: number;
  unitCost: number;
  note: string;
  actorEmail: string;
  createdAt: string;
}

export function InventoryPage() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [moveTarget, setMoveTarget] = useState<InventoryItem | null>(null);
  const [error, setError] = useState('');

  const [newItem, setNewItem] = useState({
    sku: '',
    name: '',
    category: 'Chemical',
    unit: 'liter',
    stock: '0',
    minStock: '5',
    unitCost: '0',
  });

  const [moveForm, setMoveForm] = useState({
    movementType: 'in' as 'in' | 'out' | 'adjustment',
    quantity: '1',
    unitCost: '',
    note: '',
    recordExpense: true,
  });

  const loadData = useCallback(async () => {
    const res = await fetch('/api/inventory', { credentials: 'include' });
    if (res.ok) {
      const data = (await res.json()) as { items: InventoryItem[]; recentMovements: Movement[] };
      setItems(data.items);
      setMovements(data.recentMovements);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = await fetch('/api/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        sku: newItem.sku,
        name: newItem.name,
        category: newItem.category,
        unit: newItem.unit,
        stock: Number(newItem.stock),
        minStock: Number(newItem.minStock),
        unitCost: Number(newItem.unitCost),
      }),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error || 'Failed to add item');
      return;
    }
    setShowAdd(false);
    setNewItem({ sku: '', name: '', category: 'Chemical', unit: 'liter', stock: '0', minStock: '5', unitCost: '0' });
    await loadData();
  };

  const handleMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTarget) return;
    setError('');
    const res = await fetch(`/api/inventory/${moveTarget.id}/movements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        movementType: moveForm.movementType,
        quantity: Number(moveForm.quantity),
        unitCost: moveForm.unitCost ? Number(moveForm.unitCost) : undefined,
        note: moveForm.note,
        recordExpense: moveForm.recordExpense,
      }),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error || 'Failed to record movement');
      return;
    }
    setMoveTarget(null);
    await loadData();
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-800 flex items-center">
          <Boxes className="h-6 w-6 mr-2 text-blue-600" />
          Inventory &amp; Consumables
        </h1>
        <button
          onClick={() => setShowAdd(true)}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 flex items-center"
        >
          <Plus className="h-4 w-4 mr-1" /> Add Item
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded text-sm">
          {error}
        </div>
      )}

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">SKU / Item</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Category</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Stock</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Unit Cost</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {items.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-3">
                  <div className="font-medium text-gray-900">{item.name}</div>
                  <div className="text-xs font-mono text-gray-500">{item.sku}</div>
                </td>
                <td className="px-4 py-3 text-sm text-gray-700">{item.category}</td>
                <td className="px-4 py-3 text-sm font-semibold">
                  {item.stock} {item.unit}{' '}
                  <span className="text-xs font-normal text-gray-500">(min {item.minStock})</span>
                </td>
                <td className="px-4 py-3 text-sm">${item.unitCost.toFixed(2)}</td>
                <td className="px-4 py-3">
                  {item.lowStock ? (
                    <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full bg-red-100 text-red-800">
                      <AlertTriangle className="h-3 w-3 mr-1" /> Low Stock
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-green-100 text-green-800">
                      Healthy
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <button
                    onClick={() => {
                      setMoveTarget(item);
                      setMoveForm({
                        movementType: 'in',
                        quantity: '1',
                        unitCost: String(item.unitCost),
                        note: '',
                        recordExpense: true,
                      });
                    }}
                    className="text-sm text-blue-600 hover:underline font-medium"
                  >
                    Stock In/Out
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <div className="px-4 py-3 border-b">
          <h2 className="font-semibold text-gray-800">Recent Stock Movements Ledger</h2>
        </div>
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-4 py-2 text-left text-xs uppercase text-gray-500">Item</th>
              <th className="px-4 py-2 text-left text-xs uppercase text-gray-500">Type</th>
              <th className="px-4 py-2 text-left text-xs uppercase text-gray-500">Qty</th>
              <th className="px-4 py-2 text-left text-xs uppercase text-gray-500">Note</th>
              <th className="px-4 py-2 text-left text-xs uppercase text-gray-500">Actor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {movements.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-gray-500">
                  No stock movements recorded yet.
                </td>
              </tr>
            ) : (
              movements.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-2 font-medium">{m.itemName}</td>
                  <td className="px-4 py-2">
                    <span className="inline-flex items-center uppercase text-xs font-semibold">
                      {m.movementType === 'in' ? (
                        <ArrowUpCircle className="h-3.5 w-3.5 text-green-600 mr-1" />
                      ) : (
                        <ArrowDownCircle className="h-3.5 w-3.5 text-red-600 mr-1" />
                      )}
                      {m.movementType}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    {m.quantity} {m.unit}
                  </td>
                  <td className="px-4 py-2 text-gray-600">{m.note || '-'}</td>
                  <td className="px-4 py-2 text-gray-500">{m.actorEmail}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showAdd && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
          <form onSubmit={handleCreate} className="bg-white rounded-lg p-6 w-full max-w-md space-y-3">
            <h2 className="text-xl font-bold">Add Inventory Item</h2>
            <input
              type="text"
              required
              placeholder="SKU (e.g. CHM-GLASS-01)"
              value={newItem.sku}
              onChange={(e) => setNewItem({ ...newItem, sku: e.target.value.toUpperCase() })}
              className="w-full border rounded p-2 uppercase"
            />
            <input
              type="text"
              required
              placeholder="Item Name"
              value={newItem.name}
              onChange={(e) => setNewItem({ ...newItem, name: e.target.value })}
              className="w-full border rounded p-2"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Category"
                value={newItem.category}
                onChange={(e) => setNewItem({ ...newItem, category: e.target.value })}
                className="border rounded p-2"
              />
              <input
                type="text"
                placeholder="Unit (liter, pcs)"
                value={newItem.unit}
                onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })}
                className="border rounded p-2"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Stock"
                value={newItem.stock}
                onChange={(e) => setNewItem({ ...newItem, stock: e.target.value })}
                className="border rounded p-2"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Min Stock"
                value={newItem.minStock}
                onChange={(e) => setNewItem({ ...newItem, minStock: e.target.value })}
                className="border rounded p-2"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Unit Cost"
                value={newItem.unitCost}
                onChange={(e) => setNewItem({ ...newItem, unitCost: e.target.value })}
                className="border rounded p-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 bg-gray-200 rounded">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded">
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {moveTarget && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
          <form onSubmit={handleMovement} className="bg-white rounded-lg p-6 w-full max-w-md space-y-3">
            <h2 className="text-lg font-bold">Stock Movement — {moveTarget.name}</h2>
            <p className="text-xs text-gray-500">
              Current stock: {moveTarget.stock} {moveTarget.unit}
            </p>
            <select
              value={moveForm.movementType}
              onChange={(e) =>
                setMoveForm({ ...moveForm, movementType: e.target.value as 'in' | 'out' | 'adjustment' })
              }
              className="w-full border rounded p-2"
            >
              <option value="in">Stock In (Restock)</option>
              <option value="out">Stock Out (Usage)</option>
              <option value="adjustment">Set Exact Stock (Adjustment)</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="Quantity"
                value={moveForm.quantity}
                onChange={(e) => setMoveForm({ ...moveForm, quantity: e.target.value })}
                className="border rounded p-2"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Unit Cost"
                value={moveForm.unitCost}
                onChange={(e) => setMoveForm({ ...moveForm, unitCost: e.target.value })}
                className="border rounded p-2"
              />
            </div>
            <input
              type="text"
              placeholder="Note / supplier reference"
              value={moveForm.note}
              onChange={(e) => setMoveForm({ ...moveForm, note: e.target.value })}
              className="w-full border rounded p-2"
            />
            {moveForm.movementType === 'in' && (
              <label className="flex items-center space-x-2 text-sm">
                <input
                  type="checkbox"
                  checked={moveForm.recordExpense}
                  onChange={(e) => setMoveForm({ ...moveForm, recordExpense: e.target.checked })}
                  className="rounded text-blue-600"
                />
                <span>Auto-record purchase cost as operational expense</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setMoveTarget(null)} className="px-4 py-2 bg-gray-200 rounded">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded">
                Submit
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
