// 第二批集成修正：深度状态复位、视图切换后重新断言渲染标志
import fs from 'node:fs';
const file = process.argv[2];
let text = fs.readFileSync(file, 'utf8');
const done = [], fail = [];
function sub(name, oldStr, newStr) {
  const n = text.split(oldStr).length - 1;
  if (n !== 1) { fail.push(`${name} :: 命中 ${n} 次`); return; }
  text = text.replace(oldStr, () => newStr);
  done.push(name);
}

sub('setView 断言深度', `  controls.target.set(0, 0, 0);
  controls.update();
  renderLive();
  updateReadout();
}

function setIso(){`, `  controls.target.set(0, 0, 0);
  controls.update();
  /* 从二维/透视态回来时重新断言网格与坐标轴的遮挡关系，否则地面网格会透过实体 */
  applyDashedState();
  renderLive();
  updateReadout();
}

function setIso(){`);

sub('setIso 断言深度', `function setIso(){
  if (fixedMode) return;
  if (is2D) leave2D();`, `function setIso(){
  if (fixedMode) return;
  if (is2D) leave2D();
  applyDashedState();`);

sub('restore 断言深度', `    restoreState(data);
    restoreDisplay(data);`, `    restoreState(data);
    restoreDisplay(data);
    applyDashedState();`);

fs.writeFileSync(file, text, 'utf8');
console.log(done.map(d => 'OK   ' + d).join('\n') + (fail.length ? '\n未套用:\n' + fail.join('\n') : ''));
process.exitCode = fail.length ? 2 : 0;
