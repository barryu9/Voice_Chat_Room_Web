import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
import { startTestServer } from './server.mjs';

const test = await startTestServer();
const errors = [];
let fixture;
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function login(nickname) {
  const page = await fixture.browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('vc_random_device_id', 'true');
    localStorage.setItem('vc_admin_pass', 'legacy-test-value');
  });
  await page.goto(fixture.origin + '/?admin');
  await page.getByPlaceholder('输入你的昵称...').fill(nickname);
  const remember = page.getByRole('checkbox', { name: '记住昵称，30 天内自动进入' });
  assert.ok(!await remember.isChecked());
  assert.equal(await page.evaluate(async () => (await import('/src/stores/userStore.ts')).useUserStore.getState().loginDeviceId), null);
  if (nickname === '访客测试') {
    await remember.check();
    await page.getByText('服务器已连接').waitFor();
    await page.evaluate(async () => {
      const socket = (await import('/src/services/socketService.ts')).getSocket();
      const original = socket.emit;
      socket.emit = function (event, ...args) {
        if (event !== 'user:login') return original.call(this, event, ...args);
        socket.emit = original;
        socket.io.engine.close();
        return socket;
      };
    });
    await page.locator('button[type="submit"]').click();
    await button(page, '重新登录').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('vc_nickname')), null);
  }
  await page.locator('button[type="submit"]').click();
  await page.getByTitle('管理员', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('vc_admin_pass')), null);
  return page;
}

try {
  fixture = await openBrowser(test.origin);
  const [admin, owner, guest] = await Promise.all(['管理测试', '创建测试', '访客测试'].map(login));
  await button(guest, '编辑').click();
  await guest.getByPlaceholder('输入新昵称').fill('测试改名');
  await button(guest.getByRole('dialog'), '保存').click();
  await guest.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal(await guest.evaluate(() => localStorage.getItem('vc_nickname')), '测试改名');
  assert.ok(!await guest.evaluate(() => document.cookie.includes('vc_nickname=')));
  assert.equal(await admin.evaluate(() => localStorage.getItem('vc_nickname')), null);
  await guest.reload();
  await guest.getByTitle('退出登录').waitFor();
  assert.equal(await guest.locator('header span.truncate').textContent(), '测试改名');
  assert.deepEqual(await guest.evaluate(async () => {
    const socket = (await import('/src/services/socketService.ts')).getSocket();
    return ['user:login-success', 'user:login-error', 'user:nickname-updated'].map(e => socket.listeners(e).length);
  }), [1, 1, 0]);
  await admin.getByTitle('管理员', { exact: true }).click();
  const password = admin.getByPlaceholder('输入管理员密码');
  await admin.getByLabel('管理账号', { exact: true }).fill(test.credentials().username);
  await admin.getByLabel('动态码或恢复码').fill('000000');
  await password.fill('wrong');
  await button(admin, '确认').click();
  await admin.getByRole('dialog').getByText('账号、密码或动态码不正确').waitFor();
  await password.fill(test.adminPassword);
  await admin.getByLabel('动态码或恢复码').fill(test.credentials().code);
  await button(admin, '确认').click();
  await admin.getByTitle('管理面板').click();
  assert.equal(await admin.evaluate(() => localStorage.getItem('vc_admin_pass')), null);
  const firstChannel = guest.getByTitle('加入', { exact: true }).first();
  assert.equal(await firstChannel.getAttribute('aria-label'), '加入大厅');
  await button(admin, '下移大厅').press('Enter');
  await admin.getByText('频道顺序已更新', { exact: true }).waitFor();
  await guest.waitForFunction(() => document.querySelector('[title="加入"]')?.getAttribute('aria-label') === '加入音乐频道');
  await button(admin, '上移大厅').click();
  await guest.waitForFunction(() => document.querySelector('[title="加入"]')?.getAttribute('aria-label') === '加入大厅');
  await button(admin, '诊断').click();
  await admin.getByText(/Mediasoup Worker/).waitFor();
  await admin.getByText(/UDP 0 · TCP 0/).waitFor();
  await admin.getByText(/媒体进程响应/).waitFor();
  await button(admin, '公告设置').click();
  const title = admin.getByPlaceholder('站点名称');
  await title.fill('联调聊天室');
  await button(admin, '更新').first().click();
  await guest.waitForFunction(() => document.title.includes('联调聊天室'));
  await button(admin, '关闭管理面板').click();

  await button(owner, '+ 创建频道').click();
  await owner.getByPlaceholder('输入频道名').fill('试听频道');
  const pwd = owner.getByPlaceholder('4-16位（可选）');
  await pwd.fill('123');
  await button(owner, '创建').click();
  await owner.getByRole('dialog').getByText(/密码需为/).waitFor();
  await pwd.fill('test-123');
  await button(owner, '创建').click();
  await button(owner, '加入语音').waitFor();
  await owner.getByTitle('编辑频道').click();
  const edit = owner.getByRole('dialog');
  await edit.locator('input[maxlength="16"]').focus();
  await owner.keyboard.press('Tab');
  await edit.locator('input[maxlength="6"]').fill('更新频道');
  await button(edit, '保存').click();
  await guest.getByText('更新频道', { exact: true }).first().click();
  const join = guest.getByRole('dialog');
  await join.locator('input[type="password"]').fill('wrong');
  await button(join, '进入').click();
  await join.getByText(/密码错误/).waitFor();
  await join.locator('input[type="password"]').fill('test-123');
  await button(join, '进入').click();
  await button(guest, '加入语音').waitFor();
  await guest.getByTitle('离开频道').click();
  await guest.getByTitle('退出登录').waitFor();

  const device = () => guest.evaluate(async () => (await import('/src/stores/userStore.ts')).useUserStore.getState().deviceId);
  const guestId = await device();
  assert.match(guestId, /^guest-[A-Za-z0-9_-]{43}$/);
  const privateId = () => guest.evaluate(async () => (await import('/src/stores/userStore.ts')).useUserStore.getState().loginDeviceId);
  const inputId = await privateId();
  assert.ok(inputId && inputId !== guestId);
  const roster = await admin.evaluate(async () => (await import('/src/stores/roomStore.ts')).useRoomStore.getState().onlineUsers);
  assert.ok(!JSON.stringify(roster).includes(inputId));
  assert.ok(roster.every(user => !('deviceId' in user) && !('socketId' in user)));
  const ban = admin.getByTitle('封禁 测试改名');
  await ban.click();
  await button(admin.getByRole('alertdialog'), '取消').click();
  await ban.click();
  await button(admin.getByRole('alertdialog'), '确认封禁').click();
  await admin.getByText('用户已封禁', { exact: true }).waitFor();
  await guest.getByText('你已被封禁', { exact: true }).waitFor();
  await button(guest, '重新连接').click();
  await guest.getByText('服务器已连接').waitFor();
  await guest.getByPlaceholder('输入你的昵称...').fill('原设备重试');
  await guest.locator('button[type="submit"]').click();
  await guest.getByText(/已被封禁/).waitFor();
  assert.equal(await privateId(), inputId);
  assert.equal(await device(), null);
  await admin.getByTitle('管理面板').click();
  await button(admin, '封禁列表').click();
  await button(admin, '解封').click();
  await admin.getByText('已解除封禁', { exact: true }).waitFor();
  await admin.getByText('暂无封禁记录').waitFor();
  await button(admin, '关闭管理面板').click();
  await button(guest, '重新登录').click();
  await guest.getByTitle('退出登录').waitFor();
  assert.equal(await device(), guestId);
  assert.deepEqual(await admin.evaluate(async () => {
    const socket = (await import('/src/services/socketService.ts')).getSocket();
    return ['admin:banned', 'admin:unbanned'].map(e => socket.listeners(e).length);
  }), [0, 0]);

  await guest.getByTitle('退出登录').click();
  await guest.getByPlaceholder('输入你的昵称...').waitFor();
  assert.equal(await guest.evaluate(() => localStorage.getItem('vc_nickname')), null);
  assert.equal(await guest.evaluate(() => localStorage.getItem('vc_nickname_expires')), null);
  await guest.evaluate(() => {
    document.cookie = 'vc_nickname=' + encodeURIComponent('上次昵称') + '; path=/; SameSite=Lax';
  });
  await guest.reload();
  const field = guest.getByPlaceholder('输入你的昵称...');
  await field.waitFor();
  assert.equal(await field.inputValue(), '上次昵称');
  assert.ok(!await guest.getByRole('checkbox', { name: /记住昵称/ }).isChecked());
  assert.equal(await guest.evaluate(async () => (await import('/src/stores/userStore.ts')).useUserStore.getState().loginDeviceId), null);
  assert.ok(!await guest.evaluate(() => document.cookie.includes('vc_nickname=')));
  await guest.evaluate(() => {
    document.cookie = 'vc_nickname=%ZZ; path=/; SameSite=Lax';
  });
  await guest.reload();
  await field.waitFor();
  assert.equal(await field.inputValue(), '');
  await guest.evaluate(() => {
    localStorage.setItem('vc_nickname', '已过期');
    localStorage.setItem('vc_nickname_expires', String(Date.now() - 100));
  });
  await guest.reload();
  await field.waitFor();
  assert.equal(await field.inputValue(), '');
  assert.equal(await guest.evaluate(() => localStorage.getItem('vc_nickname')), null);
  await admin.getByTitle('退出登录').click();
  await admin.getByPlaceholder('输入你的昵称...').fill('换号');
  await admin.locator('button[type="submit"]').click();
  await admin.getByTitle('管理员', { exact: true }).waitFor();
  assert.equal(await admin.getByTitle('管理面板').count(), 0);
  // A saved name is only for automatic entry during initial loading. If the
  // form has appeared, a late polling handshake must respect the user's edits.
  const delayed = await fixture.browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  delayed.on('pageerror', error => errors.push(error.message));
  await delayed.addInitScript(() => {
    localStorage.setItem('vc_random_device_id', 'true');
    localStorage.setItem('vc_nickname', '上次访客');
    localStorage.setItem('vc_nickname_expires', String(Date.now() + 60000));
  });
  let resume;
  const pending = new Promise(resolve => { resume = resolve; });
  await delayed.route('**/socket.io/**', async route => {
    await pending;
    await route.continue();
  });
  try {
    await delayed.goto(fixture.origin);
    const name = delayed.getByPlaceholder('输入你的昵称...');
    await name.waitFor({ timeout: 15000 });
    assert.equal(await name.inputValue(), '上次访客');
    await name.fill('这次访客');
    await delayed.getByRole('checkbox', { name: /记住昵称/ }).uncheck();
    resume();
    await delayed.getByText('服务器已连接').waitFor({ timeout: 10000 });
    await delayed.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await delayed.evaluate(async () =>
      (await import('/src/stores/userStore.ts')).useUserStore.getState().loginDeviceId), null);
    await button(delayed, '进入聊天室').click();
    await delayed.getByTitle('退出登录').waitFor();
    assert.equal(await delayed.evaluate(async () =>
      (await import('/src/stores/userStore.ts')).useUserStore.getState().nickname), '这次访客');
    assert.equal(await delayed.evaluate(() => localStorage.getItem('vc_nickname')), null);
    console.log('PASS: slow initial connection preserves the edited nickname and opt-out');
  } finally {
    resume();
    await delayed.close();
  }
  const privatePage = await fixture.browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  privatePage.setDefaultTimeout(13000);
  privatePage.on('pageerror', error => errors.push(error.message));
  await privatePage.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('Storage is disabled', 'SecurityError'); },
  }));
  await privatePage.goto(fixture.origin + '/?channel=lobby');
  await privatePage.getByPlaceholder('输入你的昵称...').fill('隐私窗口');
  await privatePage.getByRole('checkbox', { name: /记住昵称/ }).check();
  await privatePage.locator('button[type=submit]').click();
  await privatePage.getByText('已进入聊天室，此浏览器无法保存昵称').waitFor();
  await button(privatePage, '加入语音').click();
  await button(privatePage, '断开语音').waitFor();
  await privatePage.getByTitle('静音', { exact: true }).click();
  await button(privatePage, '断开语音').click();
  await button(privatePage, '加入语音').click();
  await button(privatePage, '断开语音').waitFor();
  assert.ok(await privatePage.evaluate(async () => {
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    return useMediaStore.getState().isMicMuted && !useMediaStore.getState().producer.track.enabled;
  }));
  await button(privatePage, '断开语音').click();
  await privatePage.reload();
  await privatePage.getByPlaceholder('输入你的昵称...').waitFor();
  console.log('PASS: nickname expiry and migration, and muted calls with local storage disabled');
  assert.deepEqual(errors, []);
  console.log('PASS: admin and guest UI, diagnostics, settings, protected channel, ban, reconnect, unban and logout');
} catch (error) {
  console.error(error.message.slice(0, 500), errors);
  throw error;
} finally {
  for (const page of fixture?.browser.contexts().flatMap(c => c.pages()) ?? []) {
    await page.evaluate(async () => (await import('/src/services/socketService.ts')).disconnectSocket()).catch(() => {});
  }
  await fixture?.close();
  await test.close();
}
