import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, ShieldCheck } from 'lucide-react';
import { authenticate, type Enrollment } from '../../services/adminSecurity';
import { showToast } from '../common/Toast';

export function CopySecret({ value, label }: { value: string; label: string }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      showToast('已复制，请妥善保管', 'success');
    } catch { showToast('请手动选择并复制', 'error'); }
  };
  return <button className="icon-btn" type="button" title={label} aria-label={label} onClick={copy}><Copy /></button>;
}

export function EnrollmentForm({ data, onCancel, onSuccess }: {
  data: Enrollment; onCancel: () => void; onSuccess: () => void;
}) {
  const [code, setCode] = useState('');
  const [saved, setSaved] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  return (
    <form className="space-y-3 text-sm" onSubmit={async e => {
      e.preventDefault();
      if (waiting || !saved) return;
      setWaiting(true);
      try {
        await authenticate({ enrollment: data.enrollment, code });
        onSuccess();
        showToast('身份验证器已绑定', 'success');
      } catch (err) { setError((err as Error).message); }
      finally { setWaiting(false); }
    }}>
      <p className="text-gray-300">用身份验证器扫码，5 分钟内完成绑定。</p>
      <QRCodeSVG value={data.uri} size={172} marginSize={4} className="mx-auto rounded-xl" aria-label="绑定验证器二维码" role="img" />
      <details>
        <summary className="cursor-pointer text-primary-400">手动输入密钥</summary>
        <div className="flex gap-1 items-center"><code className="break-all select-all">{data.secret}</code><CopySecret label="复制验证器密钥" value={data.secret} /></div>
      </details>
      <div className="glass-card px-3 pb-2">
        <div className="flex items-center justify-between"><b>一次性恢复码</b><CopySecret value={data.codes.join('\n')} label="复制恢复码" /></div>
        <div className="grid sm:grid-cols-2 gap-1 font-mono text-xs select-all">{data.codes.map(item => <span key={item}>{item}</span>)}</div>
      </div>
      <label className="flex gap-2 items-center"><input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} />已安全保存恢复码，每个仅可用一次</label>
      <input className="ui-input" aria-label="验证器动态码" placeholder="6 位动态码" inputMode="numeric" autoComplete="one-time-code" required value={code} maxLength={6} pattern="[0-9]{6}" onChange={e => setCode(e.target.value.trim())} />
      {error && <p role="alert" className="text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className="ui-action flex-1" onClick={onCancel}>取消</button>
        <button className="ui-action primary flex-1" disabled={!saved || waiting || code.length !== 6}><ShieldCheck />确认绑定</button>
      </div>
    </form>
  );
}
