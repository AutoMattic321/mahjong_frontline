/* 诊断：打印某回合战斗的僵局细节 */
'use strict';
const MJF = require('../tests/lib').loadCore();
const T = MJF.Tiles;
const seed = parseInt(process.argv[2] || '1037', 10);
const targetRound = parseInt(process.argv[3] || '12', 10);

const run = new MJF.Run({ seed, characterId: 'novice' });
let guard = 0;
while (run.phase !== 'gameover' && run.phase !== 'victory' && guard++ < 30) {
  MJF.Auto.playPrep(run);
  const battle = run.beginBattle();
  let t = 0;
  const dt = 1 / 20;
  while ((battle.state === 'countdown' || battle.state === 'running') && t < 300) {
    battle.tick(dt);
    t += dt;
    if (run.round === targetRound && Math.abs(t % 10) < dt + 1e-9) {
      const es = battle.enemies.map((e) => ({
        type: e.typeId,
        t: +e.t.toFixed(2),
        hp: Math.round(e.hp),
        blocked: e.blockTarget ? e.blockTarget.name : '-',
        slow: +e.status.slow.toFixed(2),
        speedMul: +e.speedMul.toFixed(2),
      }));
      console.log(
        `t=${t.toFixed(0)}s state=${battle.state} enemies=${battle.enemies.length} spawnIdx=${battle.spawnIdx}/${battle.spawnQueue.length} pressure=${!!battle.pressure}`
      );
      console.log('   ' + JSON.stringify(es));
      console.log(
        '   units: ' +
          battle.units
            .map((u) => `${u.name}@${u.col},${u.row0} hp${Math.round(u.hp)}/${u.maxHp} sh${Math.round(u.shield)} path${u.onPath} blk${u.blocked.length}/${u.stats.block}`)
            .join(' | ')
      );
    }
  }
  if (run.round === targetRound) {
    console.log('结果:', JSON.stringify(battle.result));
    break;
  }
  run.finishBattle(battle.result);
  if (run.phase === 'gameover' || run.phase === 'victory') break;
  MJF.Auto.rewardPhase(run);
  run.nextRound();
}
