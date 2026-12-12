/* ------------------------------------------------------------------
 * compute-core.js — 直接复用 calc-tools 工厂的纯 JS 公式/排版引擎。
 * 计算逻辑与网页 template/page.html 的 compute() 一一对应，
 * 保证 MCP 输出与 calc.getoolkit.com 上的数字完全一致。
 * ------------------------------------------------------------------ */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 三个 UMD 引擎挂到 globalThis，这里直接 require 进来
const require = createRequire(import.meta.url);
require(path.join(__dirname, '..', 'engine', 'formula.js'));
require(path.join(__dirname, '..', 'engine', 'nesting.js'));
require(path.join(__dirname, '..', 'engine', 'engine.js'));

const Formula = globalThis.Formula;
const Nest = globalThis.Nest;
const VERTICALS_DIR = path.join(__dirname, '..', 'verticals');

export function label(o) {
  if (o == null) return '';
  return typeof o === 'string' ? o : (o.en || '');
}

function num(v, scope) {
  if (typeof v === 'number') return v;
  if (v == null) return 0;
  try { return Formula.evaluate(String(v), scope); } catch { return 0; }
}

/** 把用户输入（或默认值）归一化成 scope —— 与网页 state 初始化一致 */
export function normalizeInputs(config, inputs) {
  const state = {};
  (config.inputs || []).forEach(function (f) {
    const raw = inputs && inputs[f.id] != null ? inputs[f.id] : f.default;
    // select 的 default 常写成字符串（如 "2"），公式里要跟数字比较，统一 parseFloat
    state[f.id] = (f.type === 'select' && f.numeric !== false && raw != null && !isNaN(parseFloat(raw)))
      ? parseFloat(raw) : raw;
  });
  return state;
}

/** 与网页 compute() 等价的完整计算。返回 out / layout / derived 等结构化结果。 */
export function compute(config, inputs) {
  const state = normalizeInputs(config, inputs);
  const scope = {};
  for (const k in state) scope[k] = state[k];
  const derived = {};

  // 1) 顺序求值 formulas，结果写回 scope，供后续互相引用
  (config.formulas || []).forEach(function (f) {
    let v;
    try { v = Formula.evaluate(f.expr, scope); }
    catch (e) { v = NaN; derived[f.id + '_err'] = e.message; }
    scope[f.id] = v;
    derived[f.id] = v;
  });

  // 2) 零件尺寸（公式可引用上面结果）
  const parts = (config.parts || []).map(function (p, i) {
    const w = num(p.w, scope), h = num(p.h, scope), q = num(p.qty == null ? 1 : p.qty, scope);
    return { idx: i, id: p.id, label: label(p.label), w, h, qty: Math.max(0, Math.round(q)) };
  }).filter(function (p) { return p.w > 0 && p.h > 0 && p.qty > 0; });

  // 3) 板材（非排版类工具没有 sheets/parts）
  const sheet = (config.sheets && config.sheets[0]) || null;
  const sw = sheet ? num(sheet.w, scope) : 0;
  const sh = sheet ? num(sheet.h, scope) : 0;

  // 4) 排版（无板材时给空解）
  const nest = (sheet && parts.length) ? Nest.solve({
    sheets: [{ w: sw, h: sh, label: sheet ? label(sheet.label) : '' }],
    parts: parts,
    kerf: num(config.kerf == null ? 0 : config.kerf, scope),
    allowRotate: config.allowRotate !== false
  }) : { bins: [], perSheet: 0, efficiency: 0, totalPartArea: 0 };

  // 5) 输出（边算边累积进作用域，后面的输出可引用前面的 id）
  const out = {};
  const acc = Object.assign({}, scope, {
    perSheet: nest.perSheet || (nest.bins[0] && nest.bins[0].placements.length) || 0,
    sheetsUsed: nest.bins.length,
    efficiency: nest.efficiency,
    totalPartArea: nest.totalPartArea,
    sheetArea: sw * sh,
    partsPerSheet: nest.perSheet || 0
  });
  (config.outputs || []).forEach(function (o) {
    let v = 0;
    if (o.expr) { try { v = Formula.evaluate(o.expr, acc); } catch { v = NaN; } }
    out[o.id] = v;
    acc[o.id] = v;
  });

  const layout = {
    perSheet: nest.perSheet || (nest.bins[0] && nest.bins[0].placements.length) || 0,
    sheetsUsed: nest.bins.length,
    efficiency: nest.efficiency
  };

  // 6) 成本明细（breakdown 在网页端单独用 scope+out 再算一遍）
  const s2 = Object.assign({}, scope, out, { perSheet: layout.perSheet, efficiency: layout.efficiency });
  const breakdown = (config.breakdown || []).map(function (b) {
    let v = 0;
    try { v = Formula.evaluate(b.expr, s2); } catch { v = NaN; }
    return { id: b.id || b.label?.en || '', label: label(b.label), value: v };
  });

  return {
    inputs: state,
    derived,
    parts: parts.map(p => ({ id: p.id, w: p.w, h: p.h, qty: p.qty })),
    out,
    layout,
    breakdown,
    sheet: sheet ? { w: sw, h: sh, price: num(sheet.price, scope) } : { w: 0, h: 0, price: 0 }
  };
}

// 启动时加载全部 12 份配置，按 priority 排序
export const configs = fs.readdirSync(VERTICALS_DIR)
  .filter(function (f) { return f.endsWith('.json'); })
  .map(function (f) { return JSON.parse(fs.readFileSync(path.join(VERTICALS_DIR, f), 'utf8')); })
  .sort(function (a, b) { return (a.priority || 99) - (b.priority || 99); });

export { Formula, Nest };
