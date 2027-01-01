import React, { useState, useRef, useEffect } from 'react';
import { submitAction } from '../../services/actionService';
import { AUDIO_QUALITY_TIERS } from '../../utils/constants';
import { Switch } from '../common/Switch';
import { StepperInput } from '../common/StepperInput';
import { RoomKindSelector } from './RoomKindSelector';
import type { GameKind } from '../../types/game';
import { gameCatalog } from '../../utils/gameCatalog';
import { showToast } from '../common/Toast';
import { useModalDialog } from '../../hooks/useModalDialog';

interface Props {
  onClose: () => void;
  maxNameLen: number;
  maxUsers: number;
  allowedBitrates: number[];
  voiceChangerGlobalEnabled: boolean;
}

export const CreateUserChannelModal: React.FC<Props> = ({ onClose, maxNameLen, maxUsers, allowedBitrates, voiceChangerGlobalEnabled }) => {
  const dialogRef = useModalDialog(onClose);
  const [name, setName] = useState('');
  const [max, setMax] = useState(Math.min(10, maxUsers));
  const [kind, setKind] = useState<GameKind | ''>('');
  const [bitrate, setBitrate] = useState(allowedBitrates[0] || 48);
  const [pwd, setPwd] = useState('');
  const [voiceChangerEnabled, setVoiceChangerEnabled] = useState(voiceChangerGlobalEnabled);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = async () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > maxNameLen) {
      setError(`频道名需为 1-${maxNameLen} 个字符`);
      return;
    }
    const password = pwd.trim();
    if (password && password.length < 4) return setError('密码需为 4–16 位');
    setLoading(true);
    setError('');
    try {
      await submitAction('user:channel-create', {
        gameKind: kind || undefined,
        name: trimmed, maxUsers: Math.min(max, maxUsers), audioBitrate: bitrate, password, voiceChangerEnabled,
      }, 'user:channel-created');
      showToast('频道已创建', 'success');
      onClose();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="create-channel-title" tabIndex={-1} className="glass-panel max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 w-full max-w-sm mx-4 animate-in zoom-in-95 fade-in duration-200">
        <h3 id="create-channel-title" className="text-lg font-semibold text-white mb-5">创建频道</h3>
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs text-gray-400">频道名 (≤{maxNameLen}字)</span>
            <input ref={inputRef} value={name} onChange={(e) => { setName(e.target.value); setError(''); }} maxLength={maxNameLen} placeholder="输入频道名" className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-primary-500/50 h-8" />
          </label>
          <RoomKindSelector kind={kind} limit={maxUsers} onChange={next => {
            setKind(next);
            setMax(Math.min(next ? gameCatalog[next].max : 10, maxUsers));
          }} />
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1.5">
              <span className="text-xs text-gray-400">人数上限</span>
              <StepperInput value={max} onChange={setMax} min={kind ? gameCatalog[kind].min : 2}
                max={kind ? Math.min(maxUsers, gameCatalog[kind].max) : maxUsers} />
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs text-gray-400">音质</span>
              <select value={bitrate} onChange={(e) => setBitrate(parseInt(e.target.value))} className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-8 text-sm text-white focus:outline-none focus:border-primary-500/50">
                {AUDIO_QUALITY_TIERS.filter(t => allowedBitrates.includes(t.value)).map(t => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs text-gray-400">密码（可选）</span>
            <input type="password" autoComplete="new-password" value={pwd} onChange={(e) => setPwd(e.target.value)} placeholder="4-16位（可选）" maxLength={16} className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-primary-500/50 h-8" />
          </label>
          <div className="flex items-center justify-between">
            <span className={`text-xs ${voiceChangerGlobalEnabled ? 'text-gray-400' : 'text-gray-600'}`}>允许变声器</span>
            <Switch label="允许变声器" checked={voiceChangerEnabled} disabled={!voiceChangerGlobalEnabled} onChange={setVoiceChangerEnabled} />
          </div>
          {error && <p role="alert" className="text-red-400 text-xs">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button onClick={onClose} className="flex-1 bg-gray-700 hover:bg-gray-600 text-white text-sm py-2.5 rounded-xl">取消</button>
            <button onClick={handleSubmit} disabled={loading || !name.trim()} className="flex-1 bg-primary-600 hover:bg-primary-500 disabled:bg-gray-700 disabled:text-gray-400 text-white text-sm py-2.5 rounded-xl">{loading ? '创建中...' : '创建'}</button>
          </div>
        </div>
      </div>
    </div>
  );
};
