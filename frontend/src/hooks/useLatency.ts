import { useEffect, useRef } from 'react';
import { getSocket } from '../services/socketService';
import { useUserStore } from '../stores/userStore';
import { useRoomStore } from '../stores/roomStore';

export function useLatency() {
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const measure = () => {
      const socket = getSocket();
      if (!socket?.connected) return;

      const { userId, currentRoom } = useUserStore.getState();
      if (!userId || !currentRoom) return;
      const start = performance.now();
      socket.timeout(3000).emit('latency:ping', (error: Error | null) => {
        const current = useUserStore.getState();
        if (error || !socket.connected || userId !== current.userId || currentRoom !== current.currentRoom) return;
        const latency = Math.round(performance.now() - start);
        useRoomStore.getState().setPeerLatency(userId, latency);
        socket.emit('latency:report', { latency });
      });
    };

    measure();
    intervalRef.current = setInterval(measure, 5000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, []);

  return null;
}
