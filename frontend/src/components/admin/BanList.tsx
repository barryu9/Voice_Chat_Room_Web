import React, { useCallback, useEffect, useState } from 'react';
import { useAdminStore } from '../../stores/adminStore';
import { submitAction } from '../../services/actionService';
import { getSocket } from '../../services/socketService';
import { EVENTS } from '../../utils/constants';
import { showToast } from '../common/Toast';

export const BanList: React.FC = () => {
  const bans = useAdminStore((s) => s.bans);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    getSocket()?.emit(EVENTS.CLIENT.ADMIN_BANLIST);
  }, []);

  const handleUnban = useCallback(async (deviceId: string) => {
    if (pending) return;
    setPending(deviceId);
    try {
      await submitAction(EVENTS.CLIENT.ADMIN_UNBAN, { deviceId }, EVENTS.SERVER.ADMIN_UNBANNED, data => data.deviceId === deviceId);
      getSocket()?.emit(EVENTS.CLIENT.ADMIN_BANLIST);
      showToast('已解除封禁', 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    } finally {
      setPending(null);
    }
  }, [pending]);

  if (bans.length === 0) {
    return <p className="text-sm text-gray-500 text-center py-8">暂无封禁记录</p>;
  }

  const fmt = (ms: number) => {
    if (ms <= 0) return '已过期';
    const s = Math.ceil(ms / 1000);
    if (s < 60) return `${s}秒`;
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    if (h > 0) return `${h}时${m % 60}分`;
    return `${m}分${s % 60}秒`;
  };

  return (
    <div className="space-y-2">
      {bans.map((ban) => (
        <div key={ban.deviceId} className="glass-card p-3 flex gap-2 items-center justify-between">
          <div className="min-w-0 break-all">
            <p className="text-sm text-white">{ban.nickname || '未知用户'}</p>
            <p className="text-xs text-gray-500">{ban.deviceId.slice(0, 12)}... · {ban.reason || '无原因'}</p>
            {ban.remaining != null && (
              <p className="text-[10px] text-yellow-400 mt-0.5">剩余: {fmt(ban.remaining)}</p>
            )}
          </div>
          <button
            onClick={() => handleUnban(ban.deviceId)}
            disabled={!!pending}
            className="shrink-0 min-h-8 text-sm text-green-400 hover:text-green-300 disabled:opacity-50 transition-colors"
          >
            {pending === ban.deviceId ? '解封中…' : '解封'}
          </button>
        </div>
      ))}
    </div>
  );
};
