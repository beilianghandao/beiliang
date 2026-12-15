/* 回归测试：大三人生选择 (#34) 剧情回路不能无限刷分
 *
 * 通过最小 DOM 桩加载 ../../大三人生选择.html 里的脚本，按真实点击顺序走
 * n3 → n3_1 ↔ n5_1 的考公回路，断言第二次及以后经过同一节点时分数不再叠加。
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const htmlPath = path.resolve(__dirname, '..', '..', '大三人生选择.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(scriptMatch, '页面里应当有内联脚本');
const source = `${scriptMatch[1]}\n;globalThis.__lifeState = () => ({ score: { ...score }, currentId, visited: { ...visited } });`;

function makeElement() {
  return {
    innerText: '',
    className: '',
    onclick: null,
    children: [],
    _html: '',
    set innerHTML(value) {
      this._html = value;
      if (value === '') this.children = [];
    },
    get innerHTML() { return this._html; },
    appendChild(child) { this.children.push(child); }
  };
}

const elements = {};
['scorePanel', 'sMind', 'sPractice', 'sEmotion', 'sStudy', 'sSocial', 'storyBox', 'optionBox', 'btnBack', 'btnRestart']
  .forEach(id => { elements[id] = makeElement(); });
const context = {
  document: {
    getElementById: id => elements[id] || (elements[id] = makeElement()),
    createElement: () => makeElement()
  },
  console,
  alert: () => {}
};
vm.createContext(context);
vm.runInContext(source, context);

function clickOption(index) {
  const options = elements.optionBox.children;
  assert.ok(options[index], `当前节点没有第 ${index} 个选项`);
  options[index].onclick();
  return context.__lifeState();
}

// 起点：准备公务员 → n3
clickOption(2);
assert.strictEqual(context.__lifeState().currentId, 'n3');
// n3：全职备考 → n3_1
clickOption(0);
assert.strictEqual(context.__lifeState().currentId, 'n3_1');
// n3_1：越学越焦虑，决定不考公了 → n5_1
const atN5 = clickOption(4);
assert.strictEqual(atN5.currentId, 'n5_1');
// n5_1：休整完毕，准备考公 → n3_1（第一次形成回路，n5_1 首次离开仍计分）
const backAtN31 = clickOption(2);
assert.strictEqual(backAtN31.currentId, 'n3_1');
const frozen = backAtN31.score;
// 继续在 n3_1 ↔ n5_1 之间横跳多轮：两边节点都已计过分，分数不允许再变化
for (let i = 0; i < 6; i++) {
  const loop = clickOption(i % 2 === 0 ? 4 : 2);
  assert.strictEqual(loop.currentId, i % 2 === 0 ? 'n5_1' : 'n3_1');
  assert.deepStrictEqual(loop.score, frozen, `第 ${i + 1} 次回路后分数不应继续叠加`);
}
// 回退一步：回到 n5_1，再走回 n3_1 也不应该因为回退而重复计分
elements.btnBack.onclick();
const afterBack = context.__lifeState();
assert.strictEqual(afterBack.currentId, 'n5_1');
assert.deepStrictEqual(afterBack.score, frozen);
const again = clickOption(2);
assert.strictEqual(again.currentId, 'n3_1');
assert.deepStrictEqual(again.score, frozen);
// 从 n3_1 正常退出到 endA，全程没有靠回路多拿分数
const end = clickOption(0);
assert.strictEqual(end.currentId, 'endA');
assert.deepStrictEqual(end.score, frozen);

console.log('\nAll life-choice loop regression tests passed.');
