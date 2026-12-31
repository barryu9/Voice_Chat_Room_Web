import { useState, useCallback, useEffect } from 'react';
import { Fingerprint, KeyRound, LogOut, RotateCcw, ShieldCheck, UserPlus, UserCheck, UserX, ScrollText, X } from 'lucide-react';
import { adminRequest, type Enrollment } from '../../services/adminSecurity';
import { useAdminStore } from '../../stores/adminStore';
import { showToast } from '../common/Toast';
import { EnrollmentForm, CopySecret } from './EnrollmentForm';
import { AuditLog } from './AuditLog';

interface Account { username: string; disabled: boolean; activationExpires?: string; lastLogin?: string }
const labels = { password: '修改密码', invite: '添加管理员', rotate: '更换验证器', reset: '重置账号', disable: '停用账号', enable: '启用账号' };
type Action = keyof typeof labels;
const warnings: Record<Action, string> = {
  password: '修改后，当前账号的所有管理会话将退出。',
  rotate: '新验证器绑定成功后，旧验证器和旧恢复码将失效。',
  invite: '对方需要使用激活码设置密码并绑定验证器。',
  reset: '原密码、验证器、恢复码和会话将失效。重新激活后才能登录。',
  disable: '立即结束该账号的所有管理会话。',
  enable: '允许该账号重新登录。',
};

export function SecurityPanel() {
  const profile = useAdminStore(s => s.profile);
  const owner = profile?.role === 'owner';
  const [logs, setLogs] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [task, setTask] = useState<{ action: Action; target?: string }>();
  const [issued, setIssued] = useState<{ activation: string; target: string }>();
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try { setAccounts((await adminRequest<{ accounts: Account[] }>({ action: 'list' })).accounts); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { if (owner && !logs) void refresh(); }, [refresh, owner, logs]);

  function select(action?: Action, target?: string) {
    setTask(action && { action, target });
    setError('');
    setIssued(undefined);
    setEnrollment(undefined);
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!task || busy) return;
    const { action, target } = task;
    const data = { action, username: target, ...Object.fromEntries(new FormData(e.currentTarget)) };
    setBusy(true);
    setError('');
    try {
      if (action === 'rotate') setEnrollment(await adminRequest<Enrollment>(data));
      else {
        const result = await adminRequest<{ activation?: string; target: string }>(data);
        if (result.activation) setIssued({ activation: result.activation, target: result.target });
        else showToast(labels[action] + '成功', 'success');
        if (owner && action !== 'password') void refresh();
      }
      setTask(undefined);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  if (!profile) return null;
  if (enrollment) return <EnrollmentForm data={enrollment} onCancel={() => select()} onSuccess={() => select()} />;
  return <div className="space-y-3 text-sm text-white">
    <div className="flex items-center gap-2">
      <ShieldCheck className="text-primary-400 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold break-all">{profile.username} · {owner ? '站长' : '管理员'}</p>
        <p className="text-xs text-gray-400">会话至 {new Date(profile.expiresAt).toLocaleTimeString()}</p>
      </div>
      {owner && <button className="ui-action" aria-pressed={logs} title={logs ? '账号管理' : '操作审计'}
        aria-label={logs ? '账号管理' : '操作审计'} onClick={() => { select(); setLogs(!logs); }}>
        <ScrollText /><span className="hidden min-[380px]:inline">{logs ? '账号管理' : '操作审计'}</span>
      </button>}
      <button title="退出管理" aria-label="退出管理" className="icon-btn" onClick={() => {
        void adminRequest({ action: 'logout' }).catch(e => showToast(e.message, 'error'));
      }}><LogOut /></button>
    </div>
    {logs ? <AuditLog /> : <>
      {!task && !issued && <div className="flex gap-2 flex-wrap">
        <button className="ui-action" onClick={() => select('password')}><KeyRound />修改密码</button>
        <button className="ui-action" onClick={() => select('rotate')}><Fingerprint />更换验证器</button>
        {owner && <button className="ui-action primary" onClick={() => select('invite')}><UserPlus />添加管理员</button>}
      </div>}
      {issued && <div className="glass-card p-3 space-y-2">
        <div className="flex items-center justify-between"><b className="break-all">{issued.target} · 激活码</b><button className="icon-btn" title="隐藏激活码" aria-label="隐藏激活码" onClick={() => select()}><X /></button></div>
        <div className="flex items-center gap-2"><code className="break-all select-all">{issued.activation}</code><CopySecret label="复制激活码" value={issued.activation} /></div>
        <p className="text-xs text-gray-400">仅显示一次，15 分钟内有效。请通过安全渠道私下交给对方。</p>
      </div>}
      {task && <form key={task.action} onSubmit={submit} className="glass-card p-4 space-y-3">
        <h4 className="font-semibold break-all">{labels[task.action]} {task.target}</h4>
        <p className="text-xs text-gray-400">{warnings[task.action]}</p>
        {task.action === 'invite' && <input name="username" placeholder="新账号，字母开头 3–32 位" aria-label="新管理账号" className="ui-input" required minLength={3} maxLength={32} autoComplete="off" />}
        <input type="password" className="ui-input" name="currentPassword" aria-label="当前管理密码" required maxLength={256} placeholder="输入你自己的管理密码" autoComplete="current-password" />
        {task.action === 'rotate' && <input className="ui-input" name="code" required maxLength={24} autoComplete="one-time-code" aria-label="原动态码或恢复码" placeholder="原验证器的新动态码或一次性恢复码" />}
        {task.action === 'password' && <input type="password" className="ui-input" name="password" minLength={15} maxLength={256} required aria-label="新管理密码" placeholder="新密码，至少 15 个字符" autoComplete="new-password" />}
        <div className="flex gap-2">
          <button type="button" className="ui-action" disabled={busy} onClick={() => select()}>取消</button>
          <button type="submit" className="ui-action primary" disabled={busy}>确认{labels[task.action]}</button>
        </div>
      </form>}
      {error && <p role="alert" className="text-red-400">{error}</p>}
      {owner && !task && !issued && accounts.filter(a => a.username !== profile.username).map(a => {
        const action = a.disabled ? 'enable' : 'disable';
        return <div key={a.username} className="glass-card p-3 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <b className="break-all">{a.username}</b>
            <p className="text-xs text-gray-400">{a.disabled ? '已停用' : a.activationExpires ? (Date.parse(a.activationExpires) > Date.now() ? '待激活' : '激活码已过期') : a.lastLogin ? '上次登录 ' + new Date(a.lastLogin).toLocaleString() : '已启用'}</p>
          </div>
          {!a.disabled && <button className="icon-btn" title="重置账号" aria-label={'重置账号 ' + a.username} onClick={() => select('reset', a.username)}><RotateCcw /></button>}
          <button className="icon-btn" title={labels[action]} aria-label={labels[action] + ' ' + a.username} onClick={() => select(action, a.username)}>
            {a.disabled ? <UserCheck /> : <UserX />}
          </button>
        </div>;
      })}
    </>}
  </div>;
}
