import assert from 'node:assert/strict';
import { compute, configs } from '../src/compute.js';

let pass = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); pass++; };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

console.log(`Loaded ${configs.length} calculators`);
ok(configs.length === 12, `expected 12 calculators, got ${configs.length}`);

for (const c of configs) {
  const R = compute(c, {});                    // 全部用 JSON 默认值
  const entries = Object.entries(R.out);
  ok(entries.length > 0, `${c.slug}: has outputs`);

  for (const [k, v] of entries) {
    // boolean 标志（如 weightLimit）允许，协议层会归一为 1/0
    if (typeof v === 'boolean') continue;
    ok(typeof v === 'number' && isFinite(v), `${c.slug}.${k} must be finite, got ${v}`);
  }

  // select 的默认值必须被 parseFloat 成数字（否则公式会变字符串拼接）
  for (const f of (c.inputs || [])) {
    if (f.type === 'select' && f.numeric !== false) {
      ok(typeof R.inputs[f.id] === 'number' && !isNaN(R.inputs[f.id]),
        `${c.slug}.${f.id} select default must normalize to number`);
    }
  }

  // 排版类工具：每张出数必须 > 0，利用率在 0..100%
  if (c.sheets && c.sheets.length && c.parts && c.parts.length) {
    ok(R.layout.perSheet > 0, `${c.slug}: perSheet > 0`);
    ok(R.layout.efficiency >= 0 && R.layout.efficiency <= 1.0001,
      `${c.slug}: efficiency in range, got ${R.layout.efficiency}`);
  }

  // breakdown 全部有限
  for (const b of R.breakdown) {
    ok(isFinite(b.value), `${c.slug}.breakdown.${b.id} must be finite`);
  }

  console.log(`  OK ${c.slug.padEnd(24)} ${String(entries.length).padStart(2)} outputs, ` +
              `perSheet=${String(R.layout.perSheet).padStart(3)}, ` +
              `eff=${(R.layout.efficiency * 100).toFixed(1)}%`);
}

/* ---- 输入覆盖：改参数必须真的改变输出 ---- */
const carton = configs.find(c => c.slug === 'carton-blank-yield');
ok(carton, 'carton-blank-yield exists');
const base = compute(carton, {});
const changed = compute(carton, { L: 500, W: 400, H: 300 });
ok(changed.out.perSheet !== base.out.perSheet, 'custom L/W/H changes perSheet');
ok(changed.out.boardCost !== base.out.boardCost, 'custom L/W/H changes boardCost');

/* ---- 关键公式手工核对（与网页 FEFCO 0201 逻辑一致） ---- */
// 默认 flute=C=4mm，L=320 W=220 H=180 glueLap=35 trim=5 flapGap=3
// manuL=328 manuW=228 manuH=188
// blankW=2*(328+228)+35+2*5 = 1157
// blankH=188+228-3+2*5 = 423
ok(near(base.derived.manuL, 328), `manuL=328, got ${base.derived.manuL}`);
ok(near(base.derived.blankW, 1157), `blankW=1157, got ${base.derived.blankW}`);
ok(near(base.derived.blankH, 423), `blankH=423, got ${base.derived.blankH}`);

/* ---- 混泥土：select "2" 必须变数字 2 ---- */
const concrete = configs.find(c => c.slug === 'concrete-slab-mix');
ok(concrete, 'concrete-slab-mix exists');
const cR = compute(concrete, {});
ok(cR.inputs.mix === 2, `concrete mix default must be numeric 2, got ${cR.inputs.mix} (${typeof cR.inputs.mix})`);

/* ---- 无排版类工具：layout 归零但不报错 ---- */
const weight = configs.find(c => c.slug === 'air-chargeable-weight');
ok(weight, 'air-chargeable-weight exists');
const wR = compute(weight, {});
ok(wR.layout.sheetsUsed === 0 && wR.layout.perSheet === 0, 'non-nesting tool has zero layout');
ok(Object.values(wR.out).every(isFinite), 'non-nesting outputs all finite');

console.log(`\n${pass} assertions passed — all 12 calculators OK`);
