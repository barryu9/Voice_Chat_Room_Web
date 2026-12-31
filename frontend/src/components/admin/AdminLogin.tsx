import { createPortal } from 'react-dom';
import { useState } from 'react';
import { ShieldCheck, ShieldPlus, X } from 'lucide-react';
import { adminRequest, authenticate, type Enrollment } from '../../services/adminSecurity';
import { useModalDialog } from '../../hooks/useModalDialog';
import { EnrollmentForm } from './EnrollmentForm';

function LoginDialog({ close }: { close: () => void }) {
  const [activate, setActivate] = useState(false);
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const [error, setError] = useState('');
  const [waiting, setWaiting] = useState(false);
  const dialogRef = useModalDialog(close);
  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (waiting) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setError('');
    setWaiting(true);
    try {
      if (activate) setEnrollment(await adminRequest<Enrollment>({ ...data, action: 'start' }));
      else {
        await authenticate(data);
        close();
      }
    } catch (err) { setError((err as Error).message); }
    finally { setWaiting(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="admin-login-title" tabIndex={-1}
        className={'glass-panel text-white p-5 sm:p-6 w-full mx-3 max-h-[92dvh] overflow-y-auto ' + (enrollment ? 'max-w-lg' : 'max-w-sm')}>
        <div className="flex items-center justify-between mb-4">
          <h3 id="admin-login-title" className="text-lg font-semibold flex gap-2 items-center"><ShieldCheck className="text-primary-400" />{enrollment ? '绑定验证器' : activate ? '激活管理账号' : '管理员认证'}</h3>
          <button type="button" className="icon-btn" aria-label="关闭验证" title="关闭验证" onClick={close}><X /></button>
        </div>
        {enrollment ? <EnrollmentForm data={enrollment} onCancel={close} onSuccess={close} /> :
          <form key={String(activate)} onSubmit={handleLogin} className="space-y-3 text-sm">
            {activate && <p className="text-gray-400">首次建站使用初始化口令，其他账号使用站长签发的激活码。</p>}
            <input className="ui-input" name="username" autoComplete="username" required maxLength={32} data-autofocus
              aria-label="管理账号" placeholder="管理账号" autoCapitalize="none" spellCheck={false} />
            {activate && <>
              <p className="text-xs text-gray-400">字母开头，可用数字、点、下划线和短横线，共 3–32 位</p>
              <input className="ui-input" name="activation" type="password" autoComplete="off" required maxLength={1024}
                aria-label="激活码" placeholder="初始化口令或激活码" />
            </>}
            <input className="ui-input" type="password" name="password" required minLength={activate ? 15 : undefined} maxLength={256}
              autoComplete={activate ? 'new-password' : 'current-password'} aria-label="管理员密码"
              placeholder={activate ? '新密码，至少 15 个字符' : '输入管理员密码'} />
            {!activate && <input className="ui-input" name="code" required autoComplete="one-time-code" spellCheck={false} maxLength={24}
              aria-label="动态码或恢复码" placeholder="6 位动态码或恢复码" />}
            {error && <p role="alert" className="text-red-400">{error}</p>}
            <button type="submit" disabled={waiting} className="ui-action primary w-full">{activate ? '下一步' : '确认'}</button>
            <button type="button" className="ui-action w-full" disabled={waiting} onClick={() => { setActivate(!activate); setError(''); }}>
              <ShieldPlus />{activate ? '返回登录' : '激活账号'}
            </button>
          </form>}
      </div>
    </div>
  );
}

export function AdminLogin() {
  const [show, setShow] = useState(false);
  return <>
    <button onClick={() => setShow(true)} aria-label="管理员" title="管理员" className="icon-btn"><ShieldCheck /></button>
    {show && createPortal(<LoginDialog close={() => setShow(false)} />, document.body)}
  </>;
}
