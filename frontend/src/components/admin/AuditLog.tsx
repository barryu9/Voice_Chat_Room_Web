import { useState, useEffect, useCallback, useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import { adminRequest } from '../../services/adminSecurity';

const actions: Record<string, string> = {
  'admin:auth': '登录验证', 'admin:logout': '退出管理', 'admin:enroll-start': '激活账号', 'admin:rotate-start': '更换验证器',
  'admin:account-password': '修改密码', 'admin:account-reset': '重置账号', 'admin:account-invite': '添加管理员',
  'admin:account-disable': '停用账号', 'admin:account-enable': '启用账号', 'admin:settings-update': '更新配置',
  'admin:channel-create': '创建频道', 'admin:channel-update': '编辑频道', 'admin:channel-delete': '删除频道',
  'admin:channels-reorder': '频道排序', 'admin:announcement-create': '发布公告', 'admin:announcement-delete': '删除公告',
  'admin:kick': '踢出', 'admin:unkick': '解除踢出', 'admin:ban': '封禁', 'admin:unban': '解封',
  'admin:mute-target': '禁言', 'admin:unmute-target': '解禁', 'admin:temp-mute': '临时禁言',
  'admin:report-resolve': '处理举报', 'chat:remove': '移除消息', 'invite:create': '创建邀请', 'invite:revoke': '撤销邀请',
  'admin:owner-access': '站长权限校验', 'user:channel-create': '创建临时频道',
  'user:channel-update': '编辑临时频道', 'user:channel-delete': '删除临时频道',
};
const methods: Record<string, string> = { totp: '验证器', owner: '站长激活', activate: '账号激活', recovery: '恢复码', rotate: '重新绑定' };
const outcomes: Record<string, string> = { ok: '成功', denied: '拒绝', failed: '失败', limited: '限流', pending: '待确认' };
interface Row { _id: string; actor: string; action: string; outcome: string; room?: string; target?: string; at: string }

export function AuditLog() {
  const [rows, setRows] = useState<Row[]>([]);
  const [outcome, setOutcome] = useState('');
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(async (before?: string) => {
    const id = ++request.current;
    setBusy(true);
    setError('');
    try {
      const result = await adminRequest<{ rows: Row[]; more: boolean }>({ action: 'logs', outcome, before });
      if (id !== request.current) return;
      setRows(old => before ? [...old, ...result.rows] : result.rows);
      setMore(result.more);
    } catch (e) { if (id === request.current) setError((e as Error).message); }
    finally { if (id === request.current) setBusy(false); }
  }, [outcome]);
  useEffect(() => { setRows([]); setMore(false); void refresh(); }, [refresh]);
  return <div className="space-y-2">
    <div className="flex items-center gap-2">
      <span className="text-gray-400 text-xs flex-1">保留 90 天</span>
      <select className="ui-input max-w-32" aria-label="审计结果" value={outcome} onChange={e => setOutcome(e.target.value)}>
        <option value="">全部结果</option>
        {Object.entries(outcomes).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      <button className="icon-btn" title="刷新审计" aria-label="刷新审计" onClick={() => void refresh()}><RefreshCw /></button>
    </div>
    {error && <p role="alert" className="text-red-400">{error}</p>}
    {!busy && !rows.length && !error && <p className="text-center py-6 text-gray-400">暂无记录</p>}
    {rows.map(row => <div key={row._id} className="glass-card px-3 py-2">
      <div className="flex gap-2 justify-between"><b className="break-all">{row.actor} · {actions[row.action] ?? (row.action.startsWith('limit:') ? '请求限流 · ' + row.action.slice(6) : row.action)}</b>
        <span className={'shrink-0 ' + (row.outcome === 'ok' ? 'text-green-400' : 'text-yellow-400')}>{outcomes[row.outcome]}</span></div>
      <p className="text-xs text-gray-400 break-all mt-1">{[new Date(row.at).toLocaleString(), row.room, row.action === 'admin:auth' && row.outcome === 'ok' ? methods[row.target ?? ''] : row.target].filter(Boolean).join(' · ')}</p>
    </div>)}
    {more && <button className="ui-action w-full" disabled={busy} onClick={() => void refresh(rows[rows.length - 1]._id)}>加载更多</button>}
  </div>;
}
