import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, UsersRound, Radio, Megaphone, Ban, Settings2, Clock3, Activity, Flag, ShieldCheck, X, Save } from 'lucide-react';
import { SecurityPanel } from './SecurityPanel';
import { ReportsPanel } from './ReportsPanel';
import { preferences } from '../../utils/preferences';
import React, { useState, useEffect, useRef } from 'react';
import { useRoomStore } from '../../stores/roomStore';
import { useAdminStore } from '../../stores/adminStore';
import { submitAction } from '../../services/actionService';
import { getSocket } from '../../services/socketService';
import { Switch } from '../common/Switch';
import { StepperInput } from '../common/StepperInput';
import { RoomKindSelector } from '../lobby/RoomKindSelector';
import { gameCatalog } from '../../utils/gameCatalog';
import type { GameKind } from '../../types/game';
import { showToast } from '../common/Toast';
import { BanList } from './BanList';
import { ConfirmModal } from '../common/ConfirmModal';
import { EVENTS, AUDIO_QUALITY_TIERS, getAudioQualityLabel } from '../../utils/constants';
import { useModalDialog } from '../../hooks/useModalDialog';

const DiagnosticsPanel = React.lazy(() => import('./DiagnosticsPanel').then((module) => ({ default: module.DiagnosticsPanel })));

async function saveSettingAck(key: string, value: unknown, successMsg: string) {
  try {
    await submitAction(EVENTS.CLIENT.ADMIN_SETTINGS_UPDATE, { key, value }, EVENTS.SERVER.SETTINGS_UPDATED, result => result.key === key);
    if (import.meta.env.DEV && key === 'config:random_device_id') preferences.setItem('vc_random_device_id', String(value));
    showToast(successMsg, 'success');
  } catch (error) {
    showToast((error as Error).message, 'error');
  } finally {
    getSocket()?.emit('admin:config-getall');
  }
}

const KickedSection: React.FC = () => {
  const kickedList = useAdminStore((s) => s.kickedList);
  const [, setTick] = React.useState(0);

  React.useEffect(() => {
    getSocket()?.emit(EVENTS.CLIENT.ADMIN_KICKLIST);
    const handler = (data: any) => {
      useAdminStore.getState().setKickedList(data.kicked || []);
    };
    getSocket()?.on(EVENTS.SERVER.KICKED_LIST, handler);
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => {
      getSocket()?.off(EVENTS.SERVER.KICKED_LIST, handler);
      clearInterval(timer);
    };
  }, []);

  const fmt = (ms: number) => {
    if (ms <= 0) return '已过期';
    const s = Math.ceil(ms / 1000);
    if (s < 60) return `${s}秒`;
    const m = Math.floor(s / 60);
    return `${m}分${s % 60}秒`;
  };

  if (kickedList.length === 0) return null;

  return (
    <div>
      <h4 className="text-sm font-medium text-gray-300 mb-2">踢出列表</h4>
      <div className="space-y-2">
        {kickedList.map((k) => (
          <div key={k.deviceId} className="glass-card p-3 flex items-center justify-between">
            <div>
              <p className="text-sm text-white">{k.nickname || k.deviceId}</p>
              <p className="text-xs text-gray-500">{k.deviceId}</p>
              <p className="text-[10px] text-yellow-400">剩余: {fmt(k.expiresAt - Date.now())}</p>
            </div>
            <button
              onClick={() => {
                getSocket()?.emit(EVENTS.CLIENT.ADMIN_UNKICK, { deviceId: k.deviceId });
                getSocket()?.emit(EVENTS.CLIENT.ADMIN_KICKLIST);
              }}
              className="text-sm text-green-400 hover:text-green-300"
            >
              解除
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

const UserChannelSettingsPanel: React.FC = () => {
  const config = useAdminStore((s) => s.config);

  React.useEffect(() => {
    getSocket()?.emit('admin:config-getall');
  }, []);

  const save = (key: string, value: any, msg: string) => {
    saveSettingAck(key, value, msg);
  };

  return (
    <div className="space-y-4">
      <div className="glass-card p-4 flex items-center justify-between">
        <div>
          <p className="text-sm text-white">临时频道功能</p>
          <p className="text-xs text-gray-500">允许用户自行创建临时语音频道</p>
        </div>
        <Switch label="临时频道功能" checked={config.userChannelEnabled}
          onChange={() => save('config:user_channel_enabled', !config.userChannelEnabled, '临时频道功能已更新')} />
      </div>

      <div className="glass-card p-4 space-y-3">
        <label htmlFor="setting-userChannelMaxPerDevice" className="text-sm font-medium text-gray-300">同设备最大创建数</label>
        <div className="flex items-center gap-2">
          <input id="setting-userChannelMaxPerDevice" type="number" min="0" max="20" value={config.userChannelMaxPerDevice}
            onChange={(e) => useAdminStore.getState().setConfig({ ...config, userChannelMaxPerDevice: parseInt(e.target.value) || 0 })}
            className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-primary-500/50" />
          <button onClick={() => save('config:user_channel_max_per_device', config.userChannelMaxPerDevice, '最大创建数已更新')} className="text-sm bg-primary-600 hover:bg-primary-500 text-white px-3 py-1.5 rounded-lg">保存</button>
        </div>
      </div>

      <div className="glass-card p-4 space-y-3">
        <label htmlFor="setting-userChannelMaxUsers" className="text-sm font-medium text-gray-300">最大人数上限</label>
        <div className="flex items-center gap-2">
          <input id="setting-userChannelMaxUsers" type="number" min="2" max="100" value={config.userChannelMaxUsers}
            onChange={(e) => useAdminStore.getState().setConfig({ ...config, userChannelMaxUsers: parseInt(e.target.value) || 2 })}
            className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-primary-500/50" />
          <button onClick={() => save('config:user_channel_max_users', config.userChannelMaxUsers, '人数上限已更新')} className="text-sm bg-primary-600 hover:bg-primary-500 text-white px-3 py-1.5 rounded-lg">保存</button>
        </div>
      </div>

      <div className="glass-card p-4 space-y-3">
        <h4 className="text-sm font-medium text-gray-300">可选音质</h4>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {AUDIO_QUALITY_TIERS.map((t) => {
            const selected = config.userChannelAllowedBitrates.split(',').includes(String(t.value));
            return (
              <label key={t.value} className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selected}
                  onChange={() => {
                    const arr = config.userChannelAllowedBitrates.split(',').filter(Boolean);
                    const idx = arr.indexOf(String(t.value));
                    if (idx >= 0) arr.splice(idx, 1);
                    else arr.push(String(t.value));
                    if (!arr.length) return showToast('至少保留一种可选音质', 'warning');
                    const newVal = arr.join(',');
                    useAdminStore.getState().setConfig({ ...config, userChannelAllowedBitrates: newVal });
                    save('config:user_channel_allowed_bitrates', newVal, '可选音质已更新');
                  }}
                  className="w-3.5 h-3.5 rounded border-gray-600 bg-gray-800 text-primary-500 focus:ring-primary-500"
                />
                <span className="text-sm text-gray-300">{t.label} ({t.desc})</span>
              </label>
            );
          })}
        </div>
      </div>

      <div className="glass-card p-4 space-y-3">
        <label htmlFor="setting-userChannelMaxNameLen" className="text-sm font-medium text-gray-300">频道名最大字数</label>
        <div className="flex items-center gap-2">
          <input id="setting-userChannelMaxNameLen" type="number" min="1" max="20" value={config.userChannelMaxNameLen}
            onChange={(e) => useAdminStore.getState().setConfig({ ...config, userChannelMaxNameLen: parseInt(e.target.value) || 1 })}
            className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-primary-500/50" />
          <button onClick={() => save('config:user_channel_max_name_len', config.userChannelMaxNameLen, '频道名最大字数已更新')} className="text-sm bg-primary-600 hover:bg-primary-500 text-white px-3 py-1.5 rounded-lg">保存</button>
        </div>
      </div>
    </div>
  );
};

const ChatSettings = () => {
  const { chatEnabled, chatInterval, chatLinks } = useAdminStore(s => s.config);
  const [closing, setClosing] = useState(false);
  const [seconds, setSeconds] = useState(String(chatInterval));
  useEffect(() => { setSeconds(String(chatInterval)); }, [chatInterval]);
  const toggle = (value: boolean) => {
    setClosing(false);
    void saveSettingAck('config:chat_enabled', value, value ? '已开启文字聊天' : '已关闭文字聊天');
  };
  return <div className="glass-card p-4 space-y-3 text-sm text-white">
    <div className="flex items-center justify-between">
      临时文字聊天
      <Switch label="临时文字聊天" checked={chatEnabled} onChange={v => v ? toggle(true) : setClosing(true)} />
    </div>
    {closing && chatEnabled && <div className="space-y-2">
      <p className="text-yellow-400 text-xs">关闭将立即清空所有频道的消息和举报记录。</p>
      <div className="flex gap-2">
        <button className="ui-action" onClick={() => setClosing(false)}>取消</button>
        <button className="ui-action primary" onClick={() => toggle(false)}>确认关闭聊天</button>
      </div>
    </div>}
    {chatEnabled && <>
      <div className="flex items-center justify-between gap-2">
        允许聊天链接
        <Switch label="允许聊天链接" checked={chatLinks} onChange={v => void saveSettingAck('config:chat_links', v, '聊天链接设置已更新')} />
      </div>
      <form className="flex items-center gap-2" onSubmit={e => {
        e.preventDefault();
        void saveSettingAck('config:chat_interval', Number(seconds), '发言间隔已更新');
      }}>
        <label className="flex-1" htmlFor="chat-interval">发言间隔（秒）</label>
        <input id="chat-interval" className="ui-input max-w-20" value={seconds} required min={1} max={60} type="number" onChange={e => setSeconds(e.target.value)} />
        <button className="icon-btn" type="submit" title="保存发言间隔" aria-label="保存发言间隔"><Save /></button>
      </form>
    </>}
  </div>;
};

const SettingsPanel: React.FC = () => {
  const config = useAdminStore((s) => s.config);

  React.useEffect(() => {
    getSocket()?.emit('admin:config-getall');
  }, []);

  const save = (key: string, value: any, msg: string) => {
    saveSettingAck(key, value, msg);
  };

  return (
    <div className="space-y-4">
      <ChatSettings />
      <div className="glass-card p-4 flex items-center justify-between">
        <div>
          <p className="text-sm text-white">同设备多开</p>
          <p className="text-xs text-gray-500">允许同一设备同时使用多个访客身份</p>
        </div>
        <Switch label="同设备多开" checked={config.multiLogin}
          onChange={() => save('config:multi_login', !config.multiLogin, '同设备多开已更新')} />
      </div>

      {import.meta.env.DEV && <div className="glass-card p-4 flex items-center justify-between">
        <div>
          <p className="text-sm text-white">随机设备 ID <span className="text-[10px] text-yellow-400">(DEV)</span></p>
          <p className="text-xs text-gray-500">每次打开页面使用随机设备ID，便于多开测试</p>
        </div>
        <Switch label="随机设备 ID" checked={config.randomDeviceId}
          onChange={() => {
            const next = !config.randomDeviceId;
            save('config:random_device_id', next, '随机设备ID已更新');
          }} />
      </div>}

      <div className="glass-card p-4 flex items-center justify-between">
        <div>
          <p className="text-sm text-white">全局变声器</p>
          <p className="text-xs text-gray-500">关闭后所有频道隐藏变声器功能</p>
        </div>
        <Switch label="全局变声器" checked={config.voiceChangerEnabled}
          onChange={() => save('config:voice_changer_enabled', !config.voiceChangerEnabled, '变声器全局开关已更新')} />
      </div>

      <div className="glass-card p-4 space-y-3">
        <label htmlFor="setting-banDuration" className="text-sm font-medium text-gray-300">封禁时长（分钟）</label>
        <div className="flex items-center gap-2">
          <input id="setting-banDuration" type="number" min="1" value={config.banDuration}
            onChange={(e) => useAdminStore.getState().setConfig({ ...config, banDuration: parseInt(e.target.value) || 1 })}
            className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-primary-500/50" />
          <button onClick={() => save('config:ban_duration', config.banDuration, '封禁时长已更新')}
            className="text-sm bg-primary-600 hover:bg-primary-500 text-white px-3 py-1.5 rounded-lg">保存</button>
        </div>
      </div>

      <div className="glass-card p-4 space-y-3">
        <label htmlFor="setting-muteDuration" className="text-sm font-medium text-gray-300">禁言时长（分钟）</label>
        <div className="flex items-center gap-2">
          <input id="setting-muteDuration" type="number" min="1" value={config.muteDuration}
            onChange={(e) => useAdminStore.getState().setConfig({ ...config, muteDuration: parseInt(e.target.value) || 1 })}
            className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-primary-500/50" />
          <button onClick={() => save('config:mute_duration', config.muteDuration, '禁言时长已更新')}
            className="text-sm bg-primary-600 hover:bg-primary-500 text-white px-3 py-1.5 rounded-lg">保存</button>
        </div>
      </div>

      <div className="glass-card p-4 space-y-3">
        <label htmlFor="setting-kickDuration" className="text-sm font-medium text-gray-300">踢出冷却时长（分钟）</label>
        <div className="flex items-center gap-2">
          <input id="setting-kickDuration" type="number" min="1" value={config.kickDuration}
            onChange={(e) => useAdminStore.getState().setConfig({ ...config, kickDuration: parseInt(e.target.value) || 1 })}
            className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-primary-500/50" />
          <button onClick={() => save('config:kick_duration', config.kickDuration, '踢出冷却时长已更新')}
            className="text-sm bg-primary-600 hover:bg-primary-500 text-white px-3 py-1.5 rounded-lg">保存</button>
        </div>
      </div>

      <div className="glass-card p-4 space-y-3">
        <label htmlFor="setting-pwdCooldown" className="text-sm font-medium text-gray-300">密码错误冷却（分钟）</label>
        <div className="flex items-center gap-2">
          <input id="setting-pwdCooldown" type="number" min="1" value={config.pwdCooldown}
            onChange={(e) => useAdminStore.getState().setConfig({ ...config, pwdCooldown: parseInt(e.target.value) || 1 })}
            className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-primary-500/50" />
          <button onClick={() => save('config:pwd_retry_cooldown', config.pwdCooldown, '密码错误冷却已更新')}
            className="text-sm bg-primary-600 hover:bg-primary-500 text-white px-3 py-1.5 rounded-lg">保存</button>
        </div>
      </div>
    </div>
  );
};

const tabs = [
  ['channels', '频道管理', Radio], ['announcement', '公告设置', Megaphone], ['bans', '封禁列表', Ban], ['reports', '举报处理', Flag],
  ['settings', '系统设置', Settings2], ['userchannels', '临时频道', Clock3], ['diagnostics', '诊断', Activity], ['security', '账号安全', ShieldCheck],
] as const;

export const AdminPanel: React.FC = () => {
  const showPanel = useAdminStore((s) => s.showPanel);
  const setShowPanel = useAdminStore((s) => s.setShowPanel);
  const voiceChangerGlobalEnabled = useAdminStore((s) => s.config.voiceChangerEnabled);
  const channels = useRoomStore((s) => s.channels);
  const fixedChannels = channels.filter(ch => ch.type !== 'user');
  const [reordering, setReordering] = useState(false);
  const siteName = useRoomStore((s) => s.siteName);

  const [tab, setTab] = useState<typeof tabs[number][0]>('channels');
  const [newName, setNewName] = useState('');
  const [newRoomId, setNewRoomId] = useState('');
  const [newMax, setNewMax] = useState(20);
  const [newKind, setNewKind] = useState<GameKind | ''>('');
  const [newAudioBitrate, setNewAudioBitrate] = useState(48);
  const [newPassword, setNewPassword] = useState('');
  const [newVoiceChangerEnabled, setNewVoiceChangerEnabled] = useState(voiceChangerGlobalEnabled);
  const [editRoomId, setEditRoomId] = useState('');
  const [editNewRoomId, setEditNewRoomId] = useState('');
  const [editName, setEditName] = useState('');
  const [editMax, setEditMax] = useState(20);
  const [editAudioBitrate, setEditAudioBitrate] = useState(32);
  const [editPassword, setEditPassword] = useState('');
  const [editVoiceChangerEnabled, setEditVoiceChangerEnabled] = useState(true);
  const [editError, setEditError] = useState('');
  const editPwdTouched = useRef(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createError, setCreateError] = useState('');
  const panelRef = useModalDialog(() => setShowPanel(false), showPanel);
  const createDialogRef = useModalDialog(() => { setShowCreate(false); setCreateError(''); }, showCreate);
  const [creating, setCreating] = useState(false);
  const [deleteRoomId, setDeleteRoomId] = useState('');
  const [announcementText, setAnnouncementText] = useState('');
  const [siteNameText, setSiteNameText] = useState(siteName);
  const [versionText, setVersionText] = useState(useRoomStore((s) => s.version));
  const [footerText, setFooterText] = useState(useRoomStore((s) => s.loginFooter));
  const [adminAnnouncements, setAdminAnnouncements] = useState<Array<{ id: string; message: string; createdAt: string; active: boolean }>>([]);

  useEffect(() => {
    if (showPanel) {
      setSiteNameText(siteName);
      setVersionText(useRoomStore.getState().version);
      setFooterText(useRoomStore.getState().loginFooter);
    }
  }, [showPanel, siteName]);

  useEffect(() => {
    if (showPanel && tab === 'announcement') {
      const socket = getSocket();
      const handler = (data: { announcements: Array<{ id: string; message: string; createdAt: string; active: boolean }> }) => {
        setAdminAnnouncements(data.announcements || []);
      };
      socket?.on('admin:announcements:list', handler);
      socket?.emit('admin:announcements:list');
      return () => {
        socket?.off('admin:announcements:list', handler);
      };
    }
  }, [showPanel, tab]);

  if (!showPanel) return null;

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name || creating) return;
    const password = newPassword.trim();
    if (password && password.length < 4) return setCreateError('密码需为 4–16 位');
    setCreating(true);
    setCreateError('');
    try {
      await submitAction(EVENTS.CLIENT.ADMIN_CHANNEL_CREATE, {
        gameKind: newKind || undefined,
        name, maxUsers: newMax, roomId: newRoomId.trim() || undefined, audioBitrate: newAudioBitrate,
        password, voiceChangerEnabled: newVoiceChangerEnabled,
      }, 'admin:channel-created');
      setShowCreate(false);
      setNewName('');
      setNewRoomId('');
      setNewKind('');
      setNewMax(20);
      setNewPassword('');
      showToast(`频道 "${name}" 已创建`, 'success');
    } catch (error) {
      setCreateError((error as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleUpdate = async () => {
    const name = editName.trim();
    if (!editRoomId || !name) return;
    const password = editPwdTouched.current ? editPassword.trim() : undefined;
    if (password && password.length < 4) return setEditError('密码需为 4–16 位');
    setEditError('');
    try {
      await submitAction(EVENTS.CLIENT.ADMIN_CHANNEL_UPDATE, {
        roomId: editRoomId, newRoomId: editNewRoomId.trim() || undefined,
        name, maxUsers: editMax, audioBitrate: editAudioBitrate, password, voiceChangerEnabled: editVoiceChangerEnabled,
      }, 'admin:channel-updated', reply => reply.roomId === editRoomId);
      setEditRoomId('');
      showToast(`频道 "${name}" 已更新`, 'success');
    } catch (error) {
      setEditError((error as Error).message);
    }
  };

  const handleDelete = (roomId: string) => {
    setDeleteRoomId(roomId);
  };

  const confirmDelete = async () => {
    const roomId = deleteRoomId;
    if (!roomId) return;
    try {
      await submitAction(EVENTS.CLIENT.ADMIN_CHANNEL_DELETE, { roomId }, 'admin:channel-deleted', reply => reply.roomId === roomId);
      setDeleteRoomId('');
      showToast('频道已删除', 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const handleDragStart = (index: number) => {
    setDragIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    setDragOverIndex(index);
  };

  const moveChannel = async (from: number, to: number) => {
    if (reordering || from === to || !fixedChannels[from] || !fixedChannels[to]) return;
    const reordered = [...fixedChannels];
    reordered.splice(to, 0, ...reordered.splice(from, 1));
    setReordering(true);
    try {
      await submitAction(EVENTS.CLIENT.ADMIN_CHANNELS_REORDER, {
        channels: reordered.map((ch, sortOrder) => ({ roomId: ch.roomId, sortOrder })),
      }, 'admin:channels-reordered');
      showToast('频道顺序已更新', 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    } finally {
      setReordering(false);
    }
  };

  const handleDrop = () => {
    if (dragIndex !== null && dragOverIndex !== null) void moveChannel(dragIndex, dragOverIndex);
    handleDragEnd();
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleAnnouncement = async () => {
    const message = announcementText.trim();
    if (!message) return;
    try {
      await submitAction(EVENTS.CLIENT.ADMIN_ANNOUNCEMENT_CREATE, { message }, 'admin:announcement-created');
      setAnnouncementText(current => current.trim() === message ? '' : current);
      showToast('公告已发布', 'success');
      refreshAnnouncements();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      await submitAction(EVENTS.CLIENT.ADMIN_ANNOUNCEMENT_DELETE, { id }, 'admin:announcement-deleted', result => result.id === id);
      setAdminAnnouncements(prev => prev.map(a => a.id === id ? { ...a, active: false } : a));
      showToast('公告已删除', 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const handleSiteName = () => {
    if (!siteNameText.trim()) return;
    saveSettingAck('siteName', siteNameText.trim(), '站点名称已更新');
  };

  const handleVersion = () => {
    if (!versionText.trim()) return;
    saveSettingAck('version', versionText.trim(), '版本号已更新');
  };

  const handleFooterText = () => {
    saveSettingAck('loginFooter', footerText, '登录页公告已更新');
  };

  const refreshAnnouncements = () => {
    getSocket()?.emit('admin:announcements:list');
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center sm:items-start justify-center sm:pt-[8dvh] bg-black/40 backdrop-blur-sm">
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="admin-panel-title" tabIndex={-1}
        className="theme-admin-panel glass-panel min-w-0 w-full max-w-2xl mx-2 sm:mx-4 max-h-[calc(100dvh-1rem)] sm:max-h-[84dvh] flex flex-col animate-in slide-in-from-top-4 fade-in isolate">
        <div className="theme-admin-header shrink-0 backdrop-blur-xl px-4 py-2 sm:p-5 border-b flex items-center justify-between rounded-t-2xl overflow-hidden">
          <h2 id="admin-panel-title" className="theme-admin-title text-xl font-bold">管理面板</h2>
          <button
            onClick={() => setShowPanel(false)}
            aria-label="关闭管理面板" title="关闭管理面板" className="icon-btn">
            <X />
          </button>
        </div>

        {/* Tabs */}
        <div role="group" aria-label="管理栏目" className="admin-tabs grid grid-cols-4 sm:grid-cols-8 shrink-0">
          {tabs.map(([id, name, Icon]) => (
            <button key={id} title={name} aria-pressed={tab === id} onClick={() => setTab(id)}>
              <Icon aria-hidden size={18} />{name}
            </button>
          ))}
        </div>

        <div key={tab} className="flex-1 overflow-y-auto min-h-0 p-3 sm:p-5">
          {/* Channels Tab */}
          {tab === 'channels' && (
            <div className="space-y-4">
              {/* Create button */}
              <button
                onClick={() => { setShowCreate(true); setCreateError(''); }}
                className="ui-action primary" aria-label="+ 新建频道" title="新建频道"
              >
                <Plus />新建频道
              </button>

              {/* List */}
              {fixedChannels.map((ch, index) => (
                <div
                  key={ch.roomId}
                  draggable={editRoomId !== ch.roomId}
                  onDragStart={() => { if (editRoomId !== ch.roomId) handleDragStart(index); }}
                  onDragOver={(e) => { if (editRoomId !== ch.roomId) handleDragOver(e, index); }}
                  onDrop={() => { if (editRoomId !== ch.roomId) handleDrop(); }}
                  onDragEnd={handleDragEnd}
                  className={`glass-card p-4 transition-all ${
                    dragIndex === index ? 'opacity-50 scale-95' : ''
                  } ${
                    dragOverIndex === index && dragIndex !== index ? 'border-t-2 border-primary-400' : ''
                  }`}
                >
                  <div className="flex flex-wrap gap-2 items-center justify-between mb-2">
                    <div className="min-w-0 flex items-center gap-2">
                      {editRoomId !== ch.roomId && (
                        <span aria-hidden="true"
                          className="flex items-center justify-center w-5 h-6 rounded text-gray-500 hover:text-gray-300 hover:bg-white/5 cursor-grab active:cursor-grabbing transition-colors"
                          title="拖动以调整排序"
                        >
                          <svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor">
                            <circle cx="2" cy="2" r="1.2"/>
                            <circle cx="6" cy="2" r="1.2"/>
                            <circle cx="2" cy="6" r="1.2"/>
                            <circle cx="6" cy="6" r="1.2"/>
                            <circle cx="2" cy="10" r="1.2"/>
                            <circle cx="6" cy="10" r="1.2"/>
                          </svg>
                        </span>
                      )}
                      <span className="min-w-0 break-all text-white font-medium flex items-center gap-1">
                        {ch.hasPassword && (
                          <svg className="w-3 h-3 text-yellow-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                          </svg>
                        )}
                        {ch.name}
                        {ch.gameKind && <span className="ml-2 text-xs text-gray-400">桌游 · {gameCatalog[ch.gameKind].name}</span>}
                      </span>
                    </div>
                    <span className="text-xs text-gray-500 break-all">{ch.roomId}</span>
                  </div>
                  {editRoomId === ch.roomId ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-2 items-end">
                        <div className="flex-1 min-w-[100px]">
                          <label htmlFor="editName" className="block text-xs text-gray-400 mb-1">频道名称</label>
                          <input id="editName" value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="如：大厅" className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-primary-500/50 h-8" />
                        </div>
                        <div className="w-24">
                          <label htmlFor="editNewRoomId" className="block text-xs text-gray-400 mb-1">简称</label>
                          <input id="editNewRoomId" value={editNewRoomId} onChange={(e) => setEditNewRoomId(e.target.value)} placeholder="如：lobby" className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-primary-500/50 h-8" />
                        </div>
                        <div className="w-28">
                          <span className="block text-xs text-gray-400 mb-1">人数上限</span>
                          {ch.gameKind ? <p className="text-sm">{editMax} 人 · 桌内配局</p>
                            : <StepperInput value={editMax} onChange={setEditMax} min={2} max={100} />}
                        </div>
                        <div>
                          <label htmlFor="editAudioBitrate" className="block text-xs text-gray-400 mb-1">音质</label>
                          <select
                            id="editAudioBitrate" value={editAudioBitrate}
                            onChange={(e) => setEditAudioBitrate(parseInt(e.target.value))}
                            className="w-32 bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-8 text-sm text-white focus:outline-none focus:border-primary-500/50"
                          >
                            {AUDIO_QUALITY_TIERS.map((t) => (
                              <option key={t.value} value={t.value}>{t.label}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="editPassword" className="block text-xs text-gray-400 mb-1">密码</label>
                          <input id="editPassword" value={editPassword}
                            onFocus={() => { if (ch.hasPassword && !editPwdTouched.current) { setEditPassword(''); } }}
                            onBlur={() => { if (ch.hasPassword && editPassword === '' && !editPwdTouched.current) { setEditPassword('••••••'); } }}
                            onKeyDown={e => { if (e.key === 'Backspace' || e.key === 'Delete') editPwdTouched.current = true; }}
                            onChange={(e) => { editPwdTouched.current = true; setEditPassword(e.target.value); }}
                            type="password" autoComplete="new-password" placeholder={ch.hasPassword ? '' : '4-16位（可选）'} maxLength={16} className="w-32 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-primary-500/50 h-8" />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 ml-1">
                         <span className={`text-xs ${voiceChangerGlobalEnabled ? 'text-gray-400' : 'text-gray-600'}`}>允许变声器</span>
                        <Switch label="允许变声器" checked={editVoiceChangerEnabled} disabled={!voiceChangerGlobalEnabled} onChange={setEditVoiceChangerEnabled} />
                      </div>
                      {editError && <p role="alert" className="text-red-400 text-xs">{editError}</p>}
                      <div className="flex justify-end gap-2">
                        <button onClick={() => { setEditRoomId(''); setEditError(''); }} className="bg-gray-600 hover:bg-gray-500 text-white text-sm px-3 py-1.5 rounded-lg">取消</button>
                        <button onClick={handleUpdate} className="bg-primary-600 hover:bg-primary-500 text-white text-sm px-3 py-1.5 rounded-lg">保存</button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm text-gray-400 flex gap-1 items-center" data-tip="人数上限"><UsersRound size={16} aria-hidden />{ch.maxUsers}</span>
                      <span className="text-xs text-gray-500">{getAudioQualityLabel(ch.audioBitrate ?? 32)}</span>
                      <div className="basis-full sm:basis-0 sm:flex-1" />
                      <div className="flex gap-1 mr-auto sm:mr-0">
                        <button type="button" className="icon-btn small"
                          disabled={reordering || index === 0} aria-label={`上移${ch.name}`} title="上移"
                          onClick={() => moveChannel(index, index - 1)}><ArrowUp /></button>
                        <button type="button" className="icon-btn small"
                          disabled={reordering || index === fixedChannels.length - 1} aria-label={`下移${ch.name}`} title="下移"
                          onClick={() => moveChannel(index, index + 1)}><ArrowDown /></button>
                      </div>
                      <button onClick={() => { setEditRoomId(ch.roomId); setEditNewRoomId(ch.roomId); setEditName(ch.name); setEditMax(ch.maxUsers); setEditAudioBitrate(ch.audioBitrate ?? 32); setEditPassword(ch.hasPassword ? '••••••' : ''); editPwdTouched.current = false; setEditVoiceChangerEnabled(ch.voiceChangerEnabled ?? true); setEditError(''); }} className="icon-btn small" title={'编辑 ' + ch.name} aria-label="编辑"><Pencil /></button>
                      {!ch.isDefault && (
                        <button onClick={() => handleDelete(ch.roomId)} className="icon-btn small danger" title={'删除 ' + ch.name} aria-label="删除"><Trash2 /></button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Announcement Tab */}
          {tab === 'announcement' && (
            <div className="space-y-4">
              <div className="glass-card p-4 space-y-3">
                <label htmlFor="setting-siteNameText" className="text-sm font-medium text-gray-300">站点名称</label>
                <div className="flex gap-2">
                  <input id="setting-siteNameText" value={siteNameText} onChange={(e) => setSiteNameText(e.target.value)} placeholder="站点名称" className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-primary-500/50" />
                  <button onClick={handleSiteName} className="bg-primary-600 hover:bg-primary-500 text-white text-sm px-4 py-2 rounded-lg transition-all">更新</button>
                </div>
              </div>

              <div className="glass-card p-4 space-y-3">
                <label htmlFor="setting-versionText" className="text-sm font-medium text-gray-300">版本号</label>
                <div className="flex gap-2">
                  <input id="setting-versionText" value={versionText} onChange={(e) => setVersionText(e.target.value)} placeholder="例: 2026.05.24.v1" className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-primary-500/50" />
                  <button onClick={handleVersion} className="bg-primary-600 hover:bg-primary-500 text-white text-sm px-4 py-2 rounded-lg transition-all">更新</button>
                </div>
              </div>

              <div className="glass-card p-4 space-y-3">
                <label htmlFor="setting-footerText" className="text-sm font-medium text-gray-300">登录页底部公告</label>
                <div className="flex gap-2">
                  <input id="setting-footerText" value={footerText} onChange={(e) => setFooterText(e.target.value)} placeholder="输入登录页底部公告文字" className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-primary-500/50" />
                  <button onClick={handleFooterText} className="bg-primary-600 hover:bg-primary-500 text-white text-sm px-4 py-2 rounded-lg transition-all">更新</button>
                </div>
              </div>

              <div className="glass-card p-4 space-y-3">
                <label htmlFor="setting-announcementText" className="text-sm font-medium text-gray-300">发布新公告</label>
                <div className="flex gap-2">
                  <input id="setting-announcementText"
                    value={announcementText}
                    onChange={(e) => setAnnouncementText(e.target.value)}
                    placeholder="输入公告内容..."
                    className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-primary-500/50"
                  />
                  <button onClick={handleAnnouncement} className="bg-primary-600 hover:bg-primary-500 text-white text-sm px-4 py-2 rounded-lg transition-all">发布</button>
                </div>
              </div>

              <div className="glass-card p-4 space-y-3">
                <h4 className="text-sm font-medium text-gray-300">公告列表</h4>
                {adminAnnouncements.length === 0 && (
                  <p className="text-sm text-gray-500">暂无公告</p>
                )}
                {adminAnnouncements.filter((a) => a.active).map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-2 border-b border-gray-700/30 last:border-0">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-white truncate">{a.message}</p>
                      <p className="text-xs text-gray-500">
                        {new Date(a.createdAt).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                    <button
                      onClick={() => handleDeleteAnnouncement(a.id)}
                      className="text-xs text-red-400 hover:text-red-300 ml-2 shrink-0"
                    >
                      删除
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bans Tab */}
          {tab === 'bans' && (
            <>
              <KickedSection />
              <div className="mt-4">
                <h4 className="text-sm font-medium text-gray-300 mb-2">封禁列表</h4>
                <BanList />
              </div>
            </>
          )}

          {tab === 'reports' && <ReportsPanel />}
          {tab === 'security' && <SecurityPanel />}
          {tab === 'settings' && <SettingsPanel />}

           {tab === 'userchannels' && <UserChannelSettingsPanel />}
           {tab === 'diagnostics' && <React.Suspense fallback={<p className="text-sm text-gray-500 text-center py-8">正在加载诊断面板...</p>}><DiagnosticsPanel /></React.Suspense>}

        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div ref={createDialogRef} role="dialog" aria-modal="true" aria-labelledby="admin-create-channel-title" tabIndex={-1} className="glass-panel max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 w-full max-w-lg mx-4 animate-in zoom-in-95 fade-in duration-200">
            <h3 id="admin-create-channel-title" className="text-lg font-semibold text-white mb-4">新建频道</h3>
            <div className="space-y-3">
              <label className="block">
                <span className="text-xs text-gray-400">频道名称</span>
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="如：大厅" maxLength={20} className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 mt-1 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-primary-500/50 h-8" />
              </label>
              <RoomKindSelector kind={newKind} limit={100} onChange={kind => {
                setNewKind(kind);
                setNewMax(kind ? gameCatalog[kind].max : 20);
              }} />
              <div className="flex gap-2">
                <label className="min-w-0 flex-1">
                  <span className="text-xs text-gray-400">简称（可选）</span>
                  <input value={newRoomId} onChange={(e) => setNewRoomId(e.target.value)} placeholder="如：lobby" maxLength={16} className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 mt-1 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-primary-500/50 h-8" />
                </label>
                <div className="min-w-0 w-32">
                  <span className="text-xs text-gray-400">人数上限</span>
                  <div className="mt-1">
                    <StepperInput value={newMax} onChange={setNewMax} min={newKind ? gameCatalog[newKind].min : 2}
                      max={newKind ? gameCatalog[newKind].max : 100} />
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                <label className="min-w-0 flex-1">
                  <span className="text-xs text-gray-400">音质</span>
                  <select value={newAudioBitrate} onChange={(e) => setNewAudioBitrate(parseInt(e.target.value))} className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-8 mt-1 text-sm text-white focus:outline-none focus:border-primary-500/50">
                    {AUDIO_QUALITY_TIERS.map((t) => (<option key={t.value} value={t.value}>{t.label} {t.desc}</option>))}
                  </select>
                </label>
                <label className="min-w-0 flex-1">
                  <span className="text-xs text-gray-400">密码（可选）</span>
                  <input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="4-16位" maxLength={16} className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-3 py-2 mt-1 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-primary-500/50 h-8" />
                </label>
              </div>
              <div className="flex items-center justify-between">
                <span className={`text-xs ${voiceChangerGlobalEnabled ? 'text-gray-400' : 'text-gray-600'}`}>允许变声器</span>
                <Switch label="允许变声器" checked={newVoiceChangerEnabled} disabled={!voiceChangerGlobalEnabled} onChange={setNewVoiceChangerEnabled} />
              </div>
              {createError && <p role="alert" className="text-red-400 text-xs">{createError}</p>}
              <div className="flex gap-2 pt-2">
                <button onClick={() => { setShowCreate(false); setCreateError(''); }} className="flex-1 bg-gray-700 hover:bg-gray-600 text-white text-sm py-2.5 rounded-xl" disabled={creating}>取消</button>
                <button onClick={handleCreate} disabled={!newName.trim() || creating} className="flex-1 bg-primary-600 hover:bg-primary-500 disabled:bg-gray-700 disabled:text-gray-500 text-white text-sm py-2.5 rounded-xl">{creating ? '创建中...' : '创建'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {deleteRoomId && <ConfirmModal title="删除频道" message="确定要删除该频道吗？频道内的所有用户将被踢出。" onCancel={() => setDeleteRoomId('')} onConfirm={confirmDelete} />}
    </div>
  );
};
