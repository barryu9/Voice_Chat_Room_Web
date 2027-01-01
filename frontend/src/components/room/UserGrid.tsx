import { UsersRound } from 'lucide-react';
import { useAdminStore } from '../../stores/adminStore';
import { RoomChat } from './RoomChat';
import React from 'react';
import { useRoomStore } from '../../stores/roomStore';
import { useUserStore } from '../../stores/userStore';
import { memberCodes } from '../../utils/memberNames';
import { UserCard } from './UserCard';

export const UserGrid: React.FC<{ hideChat?: boolean }> = React.memo(({ hideChat }) => {
  const chatEnabled = useAdminStore(s => s.config.chatEnabled);
  const roomId = useUserStore(s => s.currentRoom);
  const roomUsers = useRoomStore((s) => s.roomUsers);
  const userCount = useRoomStore((s) => s.userCount);
  const currentUserId = useUserStore((s) => s.userId);
  const users = Array.from(roomUsers.values()).sort((a, b) => {
    if (a.userId === currentUserId) return -1;
    if (b.userId === currentUserId) return 1;
    return 0;
  });

  const onlineUsers = useRoomStore(s => s.onlineUsers);
  const codes = memberCodes([...onlineUsers, ...users]);

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="channel-section">
          <UsersRound aria-hidden />语音成员 <span className="text-primary-400">{userCount}</span>
        </h3>
        {!hideChat && roomId && chatEnabled && <RoomChat key={roomId} roomId={roomId} />}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
        {users.map((u) => (
          <UserCard key={u.userId} user={u} code={codes.get(u.userId)} />
        ))}
        {users.length === 0 && (
          <div className="col-span-full text-center py-8 text-gray-600 text-sm">
            还没有人加入语音
          </div>
        )}
      </div>
    </div>
  );
});
