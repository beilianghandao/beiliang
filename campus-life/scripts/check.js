/* 静态检查：CI 里 npm run check 跑的就是它。
 *
 * 除了「语法能过」，还多查三件曾经真出过事的东西：
 *   1. package.json 里 npm test 挂着的测试文件必须真的存在（少一个，整条 && 链就断在半路，
 *      后面的用例根本没跑，CI 却是绿的）
 *   2. web/app.js 里用 $('#id') 取到的节点，web/index.html 必须真的有
 *      —— 之前少了 #save-button，脚本在 null.addEventListener 处抛错，
 *         后半段所有交互（键盘、寻路、弹窗点击）一起失效，而语法检查完全看不出来
 *   3. 所有 JSON 配置都能被解析
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const problems = [];
const fail = message => problems.push(message);

// —————————— 1. 语法检查 ——————————
const scripts = [];
function walk(directory) {
  fs.readdirSync(directory, { withFileTypes: true }).forEach(entry => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.js') && !full.includes(`${path.sep}web${path.sep}bundle.js`)) scripts.push(full);
  });
}
['miniprogram', 'web', 'scripts', 'tests'].forEach(dir => walk(path.join(root, dir)));
scripts.forEach(file => {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) fail(`${path.relative(root, file)} 语法错误：\n${result.stderr}`);
});

// —————————— 2. JSON 配置 ——————————
const jsonFiles = [];
function collectJson(directory) {
  fs.readdirSync(directory, { withFileTypes: true }).forEach(entry => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'node_modules') collectJson(full); }
    else if (entry.name.endsWith('.json')) jsonFiles.push(full);
  });
}
collectJson(path.join(root, 'miniprogram'));
['project.config.json', 'package.json'].forEach(file => jsonFiles.push(path.join(root, file)));
jsonFiles.forEach(file => {
  try { JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { fail(`${path.relative(root, file)} 不是合法 JSON：${error.message}`); }
});

// —————————— 3. npm test 的接线 ——————————
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const testCommand = (pkg.scripts && pkg.scripts.test) || '';
const referenced = [...testCommand.matchAll(/tests\/[\w.-]+\.js/g)].map(match => match[0]);
if (!referenced.length) fail('package.json 的 test 脚本里没有列出任何测试文件');
referenced.forEach(rel => {
  if (!fs.existsSync(path.join(root, rel))) fail(`npm test 引用了不存在的 ${rel}`);
});
const onDisk = fs.readdirSync(path.join(root, 'tests')).filter(name => name.endsWith('.test.js'));
onDisk.forEach(name => {
  if (!referenced.includes(`tests/${name}`)) fail(`tests/${name} 存在，但 npm test 没有跑它`);
});

// —————————— 4. 浏览器版的 id 契约 ——————————
// 由 JS 动态插进 DOM 的节点不在 index.html 里，这里是白名单
const DYNAMIC_IDS = new Set(['scene-full-art', 'exam-timer', 'exam-timer-bar', 'exam-note']);
const htmlSource = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
const staticIds = new Set([...htmlSource.matchAll(/id="([^"]+)"/g)].map(match => match[1]));
const appSource = fs.readFileSync(path.join(root, 'web/app.js'), 'utf8');
const usedIds = new Set([
  ...[...appSource.matchAll(/\$\('#([\w-]+)'\)/g)].map(match => match[1]),
  ...[...appSource.matchAll(/\bon\('#([\w-]+)'/g)].map(match => match[1])
]);
usedIds.forEach(id => {
  if (!staticIds.has(id) && !DYNAMIC_IDS.has(id)) fail(`web/app.js 用了 #${id}，但 web/index.html 里没有这个节点`);
});

// —————————— 5. 考试计时与「查看选择日志」的接线 ——————————
// 考试面板上挂着「查看选择日志」这个入口。开日志前必须先 pauseExam，
// 否则看日志的这段时间会在下一题第一次 tickExam 时被一次性算掉：
// 玩家只是翻了翻日志，回来一题没答就被判超时，而语法检查完全看不出来。
const examPageSource = fs.readFileSync(path.join(root, 'miniprogram/pages/game/game.js'), 'utf8');
const openLogBody = (examPageSource.match(/openLog\(\)\s*\{[\s\S]{0,600}/) || [''])[0];
if (!openLogBody.includes('pauseExam')) fail('miniprogram/pages/game/game.js 的 openLog 没有在开日志前暂停考试计时');
const webShowLogBody = (appSource.match(/function showLog\(\)\s*\{[\s\S]{0,600}/) || [''])[0];
if (!webShowLogBody.includes('pauseExam')) fail('web/app.js 的 showLog 没有在开日志前暂停考试计时');

// 超时补判必须带上「当初在等哪一题」。不带题号时，倒计时归零后的 700ms 闪红窗口里
// 玩家点掉这一题，晚到的补判回调会再记一个 -1，把下一题一起吞掉——表现就是一题凭空消失。
['miniprogram/pages/game/game.js', 'web/app.js'].forEach(file => {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  if (!/timeoutExamQuestion\(Date\.now\(\),\s*[\w.]+\)/.test(source)) {
    fail(`${file} 的补判超时没有带上当初等待的题号，晚到的回调会吞掉下一题`);
  }
});

// —————————— 汇总 ——————————
if (problems.length) {
  console.error(`检查未通过，共 ${problems.length} 处问题：\n`);
  problems.forEach(message => console.error(`  ✗ ${message}\n`));
  process.exit(1);
}
console.log(`Syntax checked ${scripts.length} JavaScript files and ${jsonFiles.length} JSON files.`);
console.log(`测试接线 ${referenced.length} 个、浏览器端 id ${usedIds.size} 个，全部对得上。`);
