import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';

const server = await startTestServer({ emptyAdmins: true });
const errors = [];
let fixture;
const button = (page, name) => page.getByRole('button', { name, exact: true });
const toggle = (page, name) => page.getByRole('switch', { name, exact: true });
const click = (page, name) => button(page, name).click();
async function guest(nickname, admin = false, width = 375) {
  const page = await fixture.browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block', viewport: { width, height: 740 } });
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => localStorage.setItem('vc_random_device_id', 'true'));
  await page.goto(fixture.origin + (admin ? '/?admin' : '/?channel=lobby'));
  await page.getByPlaceholder('输入你的昵称...').fill(nickname);
  await click(page, '进入聊天室');
  await button(page, admin ? '管理员' : '加入语音').waitFor();
  return page;
}

async function enroll(page, username, password, activation) {
  await click(page, '管理员');
  await click(page, '激活账号');
  await page.getByLabel('管理账号', { exact: true }).fill(username);
  await page.getByLabel('激活码', { exact: true }).fill(activation);
  await page.getByLabel('管理员密码').fill(password);
  await click(page, '下一步');
  const dialog = page.getByRole('dialog');
  await dialog.getByText('手动输入密钥').click();
  const secret = await dialog.locator('code').innerText();
  const { TOTP, Secret } = backend('otpauth');
  const code = new TOTP({ secret: Secret.fromBase32(secret) }).generate();
  const codes = await dialog.locator('.font-mono span').allTextContents();
  assert.equal(codes.length, 8);
  assert.ok(await button(page, '确认绑定').isDisabled());
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  await dialog.getByRole('checkbox').check();
  await page.getByLabel('验证器动态码').fill(code);
  await click(page, '确认绑定');
  await click(page, '管理面板');
  await click(page, '账号安全');
  assert.equal(await page.evaluate(secrets => secrets.some(s => [localStorage, sessionStorage].some(store => JSON.stringify(store).includes(s))),
    [password, secret, activation, ...codes]), false);
  return codes;
}

try {
  fixture = await openBrowser(server.origin);
  const owner = await guest('站长访客', true, 1280);
  const ownerPassword = randomUUID();
  await owner.getByTitle('管理员', { exact: true }).hover();
  await owner.locator('.icon-hint').getByText('管理员', { exact: true }).waitFor();
  await enroll(owner, 'roomowner', ownerPassword, server.bootstrap);
  await click(owner, '添加管理员');
  await owner.getByLabel('新管理账号').fill('operator');
  await owner.getByLabel('当前管理密码').fill(ownerPassword);
  await click(owner, '确认添加管理员');
  const activation = await owner.getByRole('dialog').locator('code').innerText();
  await click(owner, '隐藏激活码');
  const operator = await guest('协管', true, 320);
  await enroll(operator, 'operator', randomUUID(), activation);
  assert.equal(await button(operator, '操作审计').count(), 0);
  assert.equal(await button(operator, '添加管理员').count(), 0);
  await click(owner, '停用账号 operator');
  await owner.getByLabel('当前管理密码').fill(ownerPassword);
  await click(owner, '确认停用账号');
  await button(operator, '管理员').waitFor();
  await owner.getByText('已停用', { exact: true }).waitFor();
  console.log('PASS: owner initialization, authenticator, single-use activation, role separation and revocation');

  const a = await guest('甲方');
  const b = await guest('乙方', false, 320);
  await click(a, '文字聊天');
  const post = async text => {
    await a.getByLabel('聊天消息').fill(text);
    await click(a, '发送');
  };
  await post('需要处理的消息');
  await b.getByRole('button', { name: /文字聊天.*1/ }).click();
  await click(b, '屏蔽 甲方');
  await b.getByText('还没有消息').waitFor();
  await b.getByText('本次已屏蔽 1 人').click();
  await click(b, '解除屏蔽 甲方');
  await click(b, '举报 甲方');
  await b.getByText('已提交管理员处理').waitFor();
  await click(owner, '举报处理');
  await owner.getByText('需要处理的消息').waitFor();
  await click(owner, '移除并禁言 10 分钟');
  await b.getByText('还没有消息').waitFor();
  await post('发言限制测试');
  await a.getByText(/文字聊天暂时受限/).waitFor();
  await click(owner, '系统设置');
  await toggle(owner, '允许聊天链接').click();
  await b.getByPlaceholder(/仅文字/).waitFor();
  await b.getByLabel('聊天消息').fill('https://example.org');
  await click(b, '发送');
  await b.getByText('管理员已关闭聊天链接').waitFor();
  await owner.getByLabel('发言间隔（秒）').fill('5');
  await click(owner, '保存发言间隔');
  await b.getByPlaceholder(/间隔 5 秒/).waitFor();
  await toggle(owner, '临时文字聊天').click();
  await click(owner, '确认关闭聊天');
  for (const page of [a,b]) {
    await page.getByLabel('聊天消息').waitFor({ state: 'detached' });
    assert.equal(await button(page, '文字聊天').count(), 0);
    assert.ok(await button(page, '加入语音').isVisible());
  }
  const late = await guest('后来者');
  assert.equal(await button(late, '文字聊天').count(), 0);
  await toggle(owner, '临时文字聊天').click();
  await click(late, '文字聊天');
  await late.getByText('还没有消息').waitFor();
  await click(owner, '账号安全');
  await click(owner, '操作审计');
  await owner.getByText('roomowner · 处理举报').waitFor();
  await owner.getByLabel('审计结果').selectOption('ok');
  await owner.getByText('roomowner · 停用账号').waitFor();
  await click(owner, '退出管理');
  await button(owner, '管理员').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: chat blocking, reports, moderation, link policy, live disable, audit and sign-out');
} finally {
  await fixture?.close();
  await server.close();
}
