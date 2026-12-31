import { getSocket } from '../../services/socketService';
import { useCallback, useEffect, useState } from 'react';
import { CheckCheck, MessageSquareOff, RefreshCw, Trash2 } from 'lucide-react';
import { adminRequest } from '../../services/adminSecurity';
import { useAdminStore } from '../../stores/adminStore';
import { showToast } from '../common/Toast';

interface Report { roomName: string; roomId: string; nickname: string; count: number; id: string; text: string; sentAt: number }

export function ReportsPanel() {
  const [reports, setReports] = useState<Report[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const enabled = useAdminStore(s => s.config.chatEnabled);
  const refresh = useCallback(async () => {
    try {
      setReports((await adminRequest<{ reports: Report[] }>({}, 'admin:reports')).reports);
      setError('');
    } catch (e) { setReports([]); setError((e as Error).message); }
  }, []);
  useEffect(() => {
    setReports([]);
    if (!enabled) return;
    void refresh();
    const timer = setInterval(refresh, 30000);
    const socket = getSocket();
    socket?.on('admin:report-created', refresh);
    return () => { clearInterval(timer); socket?.off('admin:report-created', refresh); };
  }, [enabled, refresh]);
  async function resolve({ roomId, id }: Report, action: 'remove' | 'silence' | 'dismiss') {
    setBusy(true);
    try {
      await adminRequest({ roomId, id, action }, 'admin:report-resolve');
      showToast('举报已处理', 'success');
    } catch (e) { showToast((e as Error).message, 'error'); }
    finally { await refresh(); setBusy(false); }
  }
  return <div className="space-y-3 text-sm">
    <div className="flex justify-between items-center gap-2">
      <p className="text-gray-400 text-xs">{enabled ? '仅显示仍在频道内的被举报消息，每 30 秒刷新。' : '文字聊天已关闭'}</p>
      <button className="icon-btn" title="刷新举报" aria-label="刷新举报" disabled={!enabled || busy} onClick={() => void refresh()}><RefreshCw /></button>
    </div>
    {error && <p role="alert" className="text-red-400">{error}</p>}
    {enabled && !error && !reports.length && <p className="text-gray-400 text-center py-6">暂无待处理举报</p>}
    {enabled && reports.map(item => <div className="glass-card p-3 space-y-2" key={item.id}>
      <div className="text-xs text-gray-400 break-all">{item.roomName} · {item.nickname} · {new Date(item.sentAt).toLocaleTimeString()} · {item.count} 次举报</div>
      <p className="text-white whitespace-pre-wrap break-all">{item.text}</p>
      <div className="flex flex-wrap gap-2">
        <button className="ui-action" disabled={busy} onClick={() => void resolve(item, 'dismiss')}><CheckCheck />忽略</button>
        <button className="ui-action" disabled={busy} onClick={() => void resolve(item, 'remove')}><Trash2 />移除</button>
        <button className="ui-action" title="移除消息，全站限制该设备发送文字 10 分钟" disabled={busy} onClick={() => void resolve(item, 'silence')}><MessageSquareOff />移除并禁言 10 分钟</button>
      </div>
    </div>)}
  </div>;
}
