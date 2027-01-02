import React, { useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, ConfirmDialog, PageHeader } from '../../components/ui';
import { RotateCcw, Trash2 } from 'lucide-react';

interface RecycleItem {
  id: number;
  entity_type: string;
  entity_id: number;
  title: string;
  deleted_at: string;
  expires_at: string;
  days_left: number;
  deleted_by_name: string | null;
}

export function RecycleBinPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<RecycleItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/recycle-bin');
      setItems(data || []);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const restoreItem = async (id: number) => {
    try {
      await api.post(`/recycle-bin/${id}/restore`);
      toast('Item restored successfully', 'success');
      setItems((prev) => prev.filter((x) => x.id !== id));
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const [confirmItem, setConfirmItem] = useState<RecycleItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const deleteForever = async () => {
    if (!confirmItem) return;
    setDeleting(true);
    try {
      await api.delete(`/recycle-bin/${confirmItem.id}`);
      toast('Permanently deleted', 'success');
      setItems((prev) => prev.filter((x) => x.id !== confirmItem.id));
      setConfirmItem(null);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="7-Day Recycle Bin"
        subtitle="Deleted employees, leads, deals, proposals, invoices, and projects stay here for 7 days for 1-click recovery before auto-purging."
      />

      <Card className="p-5">
        {loading ? (
          <p className="text-sm text-slate-500">Loading deleted items...</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">Recycle Bin is empty.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2.5 pr-4">Item</th>
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 pr-4">Deleted By</th>
                  <th className="py-2.5 pr-4">Auto-Purge</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 pr-4 font-medium text-slate-900">{item.title}</td>
                    <td className="py-3 pr-4">
                      <Badge variant="slate">{item.entity_type.toUpperCase()}</Badge>
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-500">
                      {item.deleted_by_name || 'Admin'} · {new Date(item.deleted_at).toLocaleDateString()}
                    </td>
                    <td className="py-3 pr-4">
                      <Badge variant={item.days_left <= 1 ? 'rose' : 'amber'}>
                        {item.days_left}d left
                      </Badge>
                    </td>
                    <td className="py-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => restoreItem(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmItem(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(confirmItem)}
        title="Permanently Delete Item?"
        message={`"${confirmItem?.title || ''}" will be permanently deleted and cannot be recovered.`}
        confirmLabel="Delete Forever"
        busy={deleting}
        onCancel={() => setConfirmItem(null)}
        onConfirm={deleteForever}
      />
    </div>
  );
}
