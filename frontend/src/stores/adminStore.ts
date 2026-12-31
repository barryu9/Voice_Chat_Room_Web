import { create } from 'zustand';

interface KickedUser {
  deviceId: string;
  nickname?: string;
  expiresAt: number;
}

export type AdminProfile = { username: string; role: 'owner' | 'admin'; expiresAt: number };
export type ChatPolicy = { chatEnabled: boolean; chatLinks: boolean; chatInterval: number };

interface AdminConfig extends ChatPolicy {
  multiLogin: boolean;
  banDuration: number;
  muteDuration: number;
  kickDuration: number;
  pwdCooldown: number;
  userChannelEnabled: boolean;
  voiceChangerEnabled: boolean;
  userChannelMaxPerDevice: number;
  userChannelMaxUsers: number;
  userChannelAllowedBitrates: string;
  userChannelAutoDelete: number;
  userChannelMaxNameLen: number;
  randomDeviceId: boolean;
}

interface BanTarget {
  userId: string;
  nickname: string;
}

interface AdminState {
  banTarget: BanTarget | null;
  setBanTarget: (target: BanTarget | null) => void;
  isAdmin: boolean;
  showPanel: boolean;
  bans: { deviceId: string; nickname: string; reason: string; createdAt: string; remaining?: number }[];
  kickedList: KickedUser[];
  config: AdminConfig;
  profile?: AdminProfile;
  setAdmin: (v: boolean, profile?: AdminProfile) => void;
  setShowPanel: (v: boolean) => void;
  setBans: (b: AdminState['bans']) => void;
  setKickedList: (list: KickedUser[]) => void;
  setConfig: (c: AdminConfig) => void;
}

export const useAdminStore = create<AdminState>((set) => ({
  isAdmin: false,
  showPanel: false,
  bans: [],
  kickedList: [],
  config: {
    chatEnabled: true, chatLinks: true, chatInterval: 2,
    multiLogin: false, banDuration: 1440, muteDuration: 60, kickDuration: 60, pwdCooldown: 5,
    userChannelEnabled: false, voiceChangerEnabled: true, userChannelMaxPerDevice: 1,
    userChannelMaxUsers: 10, userChannelAllowedBitrates: '48', userChannelAutoDelete: 10,
    userChannelMaxNameLen: 6, randomDeviceId: false,
  },
  banTarget: null,
  setBanTarget: (banTarget) => set({ banTarget }),
  setAdmin: (isAdmin, profile) => set(isAdmin ? { isAdmin, profile } : { isAdmin, profile: undefined, banTarget: null, kickedList: [], bans: [], showPanel: false }),
  setShowPanel: (v) => set({ showPanel: v }),
  setBans: (b) => set({ bans: b }),
  setKickedList: (list) => set({ kickedList: list }),
  setConfig: (c) => set({ config: c }),
}));
