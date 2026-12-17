const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); }
  catch (error) { failures.push({ name, error }); console.error(`✗ ${name}\n      ${error.message}`); }
}

const webApp = read('web/app.js');
const webCss = read('web/styles.css');
const mpJs = read('miniprogram/pages/game/game.js');
const mpWxml = read('miniprogram/pages/game/game.wxml');
const mpWxss = read('miniprogram/pages/game/game.wxss');

// ============ #58 场景 / 任务 / 请求 / 连锁面板必须能关掉 ============

test('Web 四类故事面板都渲染了关闭按钮', () => {
  assert.ok(/const panelClose = '<button class="panel-close" data-action="close"/.test(webApp), '应定义统一的关闭按钮');
  ['scene', 'quest', 'request', 'chain'].forEach(name => {
    const pattern = new RegExp(`openModal\\('${name}', \`[^\`]*\\$\\{panelClose\\}`);
    assert.ok(pattern.test(webApp), `openModal('${name}') 的面板里缺少关闭按钮`);
  });
});

test('Web 支持 Esc 与点击空白关闭故事面板，考试 / 结局不会被误关', () => {
  assert.ok(/event\.key === 'Escape'/.test(webApp), '键盘事件应处理 Escape');
  assert.ok(/modalMask\.addEventListener\('click'/.test(webApp), '遮罩应监听点击');
  assert.ok(/function dismissCurrentPanel\(\)/.test(webApp), '应有统一的面板关闭入口');
  const list = (webApp.match(/const DISMISSABLE_MODALS = \[([^\]]*)\]/) || [])[1] || '';
  ['scene', 'quest', 'request', 'chain'].forEach(name => {
    assert.ok(list.includes(`'${name}'`), `可关闭列表面板缺少 ${name}`);
  });
  assert.ok(!list.includes("'exam'"), '考试面板不能通过 Esc / 空白误触关闭');
  assert.ok(!list.includes("'ending'"), '结局页不能用 Esc / 空白关掉');
  const dismiss = (webApp.match(/function dismissCurrentPanel\(\) \{([\s\S]*?)\n\}/) || [])[1] || '';
  assert.ok(/closeModal\(\)/.test(dismiss), '关闭时要走 closeModal');
  assert.ok(/updateHUD\(\)/.test(dismiss), '关闭后要刷新 HUD');
});

test('小程序四类故事面板都带关闭按钮，关闭只回地图不结算', () => {
  ['scene', 'quest', 'request', 'chain'].forEach(name => {
    const marker = `<view wx:if="{{modal === '${name}'}}" class="story-panel`;
    const start = mpWxml.indexOf(marker);
    assert.ok(start >= 0, `找不到 ${name} 面板`);
    const next = mpWxml.indexOf('<view wx:if="{{modal ===', start + marker.length);
    const block = mpWxml.slice(start, next > 0 ? next : undefined);
    assert.ok(block.includes('bindtap="closeStory"'), `${name} 面板缺少关闭按钮`);
  });
  const handler = (mpJs.match(/closeStory\(\) \{([\s\S]*?)\n  \},/) || [])[1] || '';
  ['scene', 'quest', 'request', 'chain'].forEach(name => {
    assert.ok(handler.includes(`'${name}'`), `closeStory 未覆盖 ${name} 面板`);
  });
  assert.ok(/setData\(\{ modal: '' \}\)/.test(handler), '关闭后应回到校园画布');
  assert.ok(!/applyChoice|applyDialogueChoice|autosave|pushLog/.test(handler), '关闭操作不能推进周次或写日志');
});

test('双端都有关闭按钮的浅色样式', () => {
  assert.ok(/\.story-panel>\.panel-close\{/.test(webCss), 'Web 缺少 story-panel 关闭按钮样式');
  assert.ok(/\.story-panel>\.panel-close \{/.test(mpWxss), '小程序缺少 story-panel 关闭按钮样式');
});

// ============ 汇总 ============
if (failures.length) {
  console.error(`\n通过 ${passed} 条，失败 ${failures.length} 条。`);
  process.exit(1);
}
console.log(`\nAll ${passed} ui control tests passed.`);
