// 展开态布局：把每件展品的投影包围盒当成一张卡片，按高度降序逐行装箱。
// 参考 ashemag/human-atlas 的 app/explosion-layout.ts（14 行原版），
// 这里只做纯几何、不依赖 three，便于单测与 CLI 复用。
//
// 与 CSS 坐标不同，3D 里 +y 朝上，所以第一行（最高的卡片）在 +y 侧，
// 整张布局以原点为中心；调用方再加一个抬升量即可让最低件离开地面。

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * @param {Array<{id?:string, size:[number,number,number]}>} parts 依次排列的部件
 * @param {{aspect?:number, pad?:number, minCell?:number, spread?:number}} options
 *   aspect 近似取相机可视宽高比；pad 为卡片之间的留白；spread 为目标行宽的放大系数
 * @returns {{cells:Array<{x:number,y:number,width:number,height:number|null}>, width:number, height:number}}
 */
export function packLayout(parts, { aspect = 1.5, pad = 0.09, minCell = 0.035, spread = 1.18 } = {}) {
  if (!Array.isArray(parts) || !parts.length) return { cells: [], width: 0, height: 0 };
  const cards = parts.map((part, index) => {
    const size = Array.isArray(part?.size) ? part.size : [0, 0, 0];
    return {
      index,
      id: String(part?.id ?? index),
      w: Math.max(minCell, Math.abs(Number(size[0]) || 0)) + pad,
      h: Math.max(minCell, Math.abs(Number(size[1]) || 0)) + pad,
    };
  });
  const area = cards.reduce((total, card) => total + card.w * card.h, 0);
  const widest = Math.max(0.3, ...cards.map(card => card.w));
  const targetWidth = Math.max(widest, Math.sqrt(area * clamp(aspect, 0.5, 1.5)) * spread);

  // 高度优先，等高时按 id 稳定排序，保证同一批部件每次排出来一样。
  const ordered = [...cards].sort((a, b) => b.h - a.h || a.id.localeCompare(b.id));
  const cells = new Array(parts.length).fill(null);
  let x = 0, rowTop = 0, rowHeight = 0, usedWidth = 0;
  for (const card of ordered) {
    if (x > 0 && x + card.w > targetWidth) { x = 0; rowTop += rowHeight; rowHeight = 0; }
    cells[card.index] = { x: x + card.w / 2, y: -(rowTop + card.h / 2), width: card.w, height: card.h };
    x += card.w;
    usedWidth = Math.max(usedWidth, x);
    rowHeight = Math.max(rowHeight, card.h);
  }
  const height = rowTop + rowHeight;
  for (const cell of cells) {
    cell.x -= usedWidth / 2;
    cell.y += height / 2;
  }
  return { cells, width: usedWidth, height };
}
