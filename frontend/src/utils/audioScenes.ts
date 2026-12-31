export const scenes = [
  { id: 'standard', name: '日常通话', echo: true, noise: 'strong', agc: true, clarity: false, threshold: -45 },
  { id: 'headset', name: '安静耳机 · 关闭回声消除', echo: false, noise: 'off', agc: true, clarity: false, threshold: -55 },
  { id: 'speaker', name: '手机外放 · 轻柔降噪', echo: true, noise: 'gentle', agc: true, clarity: false, threshold: -52 },
  { id: 'game', name: '游戏开黑 · 耳麦', echo: false, noise: 'strong', agc: true, clarity: true, threshold: -44 },
  { id: 'busy', name: '嘈杂环境', echo: true, noise: 'strong', agc: true, clarity: true, threshold: -40 },
] as const;

export type Scene = typeof scenes[number];

export function currentScene(echo: boolean, noise: string, agc: boolean, clarity: boolean, threshold: number) {
  return scenes.find(s => s.echo === echo && s.noise === noise && s.agc === agc &&
    s.clarity === clarity && s.threshold === threshold)?.id ?? '';
}
