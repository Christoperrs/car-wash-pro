import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

interface AuditLogItem {
  id: number;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  ipAddress: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    fetch(`/api/audit-logs?page=${page}&limit=25`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { logs?: AuditLogItem[]; pagination?: { totalPages: number } } | null) => {
        if (d?.logs) setLogs(d.logs);
        if (d?.pagination) setTotalPages(d.pagination.totalPages);
      })
      .catch(() => {});
  }, [page]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-800 flex items-center">
        <ShieldAlert className="h-6 w-6 mr-2 text-blue-600" />
        Security &amp; ERP Audit Logs
      </h1>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Timestamp</th>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Actor</th>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Action</th>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Entity</th>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">IP</th>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Metadata</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-gray-500">
                  No audit events recorded yet.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2.5 text-xs text-gray-600 whitespace-nowrap">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 font-medium">{log.actorEmail}</td>
                  <td className="px-4 py-2.5">
                    <span className="font-mono text-xs bg-gray-100 px-2 py-0.5 rounded">
                      {log.action}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-600">
                    {log.entityType} {log.entityId ? `#${log.entityId}` : ''}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-500">
                    {log.ipAddress || '-'}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-gray-500 max-w-xs truncate">
                    {JSON.stringify(log.metadata)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex justify-between items-center bg-white px-4 py-3 rounded-lg shadow text-sm">
        <span>
          Page {page} of {totalPages}
        </span>
        <div className="space-x-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="px-3 py-1 border rounded disabled:opacity-50"
          >
            Previous
          </button>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1 border rounded disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
