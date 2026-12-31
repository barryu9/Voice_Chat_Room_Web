import { create } from 'zustand';
import type { Channel, UserInfo, Announcement, OnlineUser } from '../utils/constants';

let notificationTimer: ReturnType<typeof setTimeout> | null = null;

interface RoomState {
  channels: Channel[];
  roomUsers: Map<string, UserInfo>;
  onlineUsers: OnlineUser[];
  onlineSidebarOpen: boolean;
  mobileMembersOpen: boolean;
  activityLogs: { id: string; message: string; time: number }[];
  emojis: Map<string, { value: string; sentAt: number }>;
  userCount: number;
  priorityUsers: Set<string>;
  togglePriority: (userId: string) => void;
  activeSpeakers: Map<string, { level: number; isSpeaking: boolean }>;
  peerLatencies: Map<string, number>;
  vcStates: Map<string, { enabled: boolean; presetLabel: string }>;
  announcements: Announcement[];
  notification: string;
  siteName: string;
  version: string;
  loginFooter: string;
  pendingChannelId: string;
  setPendingChannelId: (id: string) => void;
  setChannels: (ch: Channel[]) => void;
  addChannel: (ch: Channel) => void;
  removeChannel: (roomId: string) => void;
  updateChannel: (roomId: string, updates: Partial<Channel>) => void;
  setRoomUsers: (users: UserInfo[]) => void;
  setOnlineUsers: (users: OnlineUser[]) => void;
  setMobileMembersOpen: (open: boolean) => void;
  setOnlineSidebarOpen: (open: boolean) => void;
  addActivityLog: (message: string) => void;
  clearActivityLogs: () => void;
  setEmoji: (userId: string, emoji: string) => void;
  addUser: (user: UserInfo) => void;
  removeUser: (userId: string) => void;
  updateUserNickname: (userId: string, nickname: string) => void;
  setUserReconnecting: (user: UserInfo, reconnecting: boolean) => void;
  setActiveSpeakers: (speakers: { userId: string; level: number; isSpeaking: boolean }[]) => void;
  setPeerLatency: (userId: string, latency: number) => void;
  setVcState: (userId: string, state: { enabled: boolean; presetLabel: string }) => void;
  removeVcState: (userId: string) => void;
  clearVcStates: () => void;
  setAnnouncements: (list: Announcement[]) => void;
  setNotification: (msg: string) => void;
  setSiteName: (name: string) => void;
  setVersion: (v: string) => void;
  setLoginFooter: (text: string) => void;
}

export const useRoomStore = create<RoomState>((set) => ({
  channels: [],
  roomUsers: new Map(),
  onlineUsers: [],
  onlineSidebarOpen: true,
  mobileMembersOpen: false,
  activityLogs: [],
  emojis: new Map(),
  userCount: 0,
  priorityUsers: new Set(),
  togglePriority: userId => set(s => {
    const priorityUsers = new Set(s.priorityUsers);
    if (priorityUsers.has(userId)) priorityUsers.delete(userId);
    else if (s.roomUsers.has(userId)) priorityUsers.add(userId);
    return { priorityUsers };
  }),
  activeSpeakers: new Map(),
  peerLatencies: new Map(),
  vcStates: new Map(),
  announcements: [],
  notification: '',
  siteName: '语音聊天室',
  version: '',
  loginFooter: '',
  pendingChannelId: '',

  setPendingChannelId: (id) => set({ pendingChannelId: id }),

  setChannels: (ch) => set({ channels: ch }),
  addChannel: (ch) => set((s) => ({ channels: [...s.channels, ch] })),
  removeChannel: (roomId) =>
    set((s) => ({ channels: s.channels.filter((c) => c.roomId !== roomId) })),
  updateChannel: (roomId, updates) =>
    set((s) => ({
      channels: s.channels.map((c) =>
        c.roomId === roomId ? { ...c, ...updates } : c
      ),
    })),

  setRoomUsers: (users) =>
    set({ roomUsers: new Map(users.map((u) => [u.userId, u])), userCount: users.length,
      priorityUsers: new Set(), activeSpeakers: new Map(), peerLatencies: new Map() }),
  setOnlineUsers: (users) => set({ onlineUsers: users }),
  setMobileMembersOpen: (mobileMembersOpen) => set({ mobileMembersOpen }),
  setOnlineSidebarOpen: (onlineSidebarOpen) => set({ onlineSidebarOpen }),
  addActivityLog: (message) => set((s) => ({ activityLogs: [...s.activityLogs, { id: `${Date.now()}-${Math.random()}`, message, time: Date.now() }].slice(-80) })),
  clearActivityLogs: () => set({ activityLogs: [], emojis: new Map() }),
  setEmoji: (userId, emoji) => set((s) => { const emojis = new Map(s.emojis); emojis.set(userId, { value: emoji, sentAt: Date.now() }); return { emojis }; }),
  addUser: (user) =>
    set((s) => {
      const m = new Map(s.roomUsers);
      m.set(user.userId, user);
      return { roomUsers: m, userCount: m.size };
    }),
  removeUser: (userId) =>
    set((s) => {
      const m = new Map(s.roomUsers);
      m.delete(userId);
      const activeSpeakers = new Map(s.activeSpeakers);
      activeSpeakers.delete(userId);
      const priorityUsers = new Set(s.priorityUsers);
      priorityUsers.delete(userId);
      const emojis = new Map(s.emojis);
      const peerLatencies = new Map(s.peerLatencies);
      emojis.delete(userId);
      peerLatencies.delete(userId);
      return { roomUsers: m, userCount: m.size, activeSpeakers, priorityUsers, emojis, peerLatencies };
    }),
  updateUserNickname: (userId, nickname) =>
    set((s) => {
      const m = new Map(s.roomUsers);
      const u = m.get(userId);
      if (u) {
        m.set(userId, { ...u, nickname });
        return { roomUsers: m };
      }
      return {};
    }),
  setUserReconnecting: (user, reconnecting) =>
    set((s) => {
      const m = new Map(s.roomUsers);
      const current = m.get(user.userId);
      if (!current && !reconnecting) return {};
      m.set(user.userId, { ...(current || user), ...user, reconnecting });
      return { roomUsers: m, userCount: m.size };
    }),

  setActiveSpeakers: (speakers) =>
    set((s) => {
      let next: typeof s.activeSpeakers | undefined;
      for (const { userId, level, isSpeaking } of speakers) {
        if (!s.roomUsers.has(userId)) continue;
        const previous = s.activeSpeakers.get(userId);
        if (!isSpeaking ? !previous : previous?.level === level) continue;
        next ??= new Map(s.activeSpeakers);
        if (isSpeaking) next.set(userId, { level, isSpeaking });
        else next.delete(userId);
      }
      return next ? { activeSpeakers: next } : s;
    }),

  setPeerLatency: (userId, latency) =>
    set((s) => {
      const m = new Map(s.peerLatencies);
      m.set(userId, latency);
      return { peerLatencies: m };
    }),

  setVcState: (userId, state) =>
    set((s) => {
      const m = new Map(s.vcStates);
      m.set(userId, state);
      return { vcStates: m };
    }),

  removeVcState: (userId) =>
    set((s) => {
      const m = new Map(s.vcStates);
      m.delete(userId);
      return { vcStates: m };
    }),

  clearVcStates: () => set({ vcStates: new Map() }),

  setAnnouncements: (list) => set({ announcements: list }),
  setNotification: (msg) => {
    if (notificationTimer) { clearTimeout(notificationTimer); notificationTimer = null; }
    if (msg) {
      notificationTimer = setTimeout(() => {
        notificationTimer = null;
        useRoomStore.setState({ notification: '' });
      }, 10000);
    }
    set({ notification: msg });
  },
  setSiteName: (name) => set({ siteName: name }),
  setVersion: (v) => set({ version: v }),
  setLoginFooter: (text) => set({ loginFooter: text }),
}));
