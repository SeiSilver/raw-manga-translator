// Draws fake comic pages with known answers to measure OCR
export const PAGES = {
  ja: { font: '"Yu Gothic"', vertical: true, texts: ['お前は誰だ？', '早く逃げろ！', '私が必ず守ってみせる', 'ありがとう先生'] },
  zh: { font: '"Microsoft YaHei"', texts: ['你竟然敢打我的徒弟！', '快走，那个怪物要来了！', '林凡，你终于回来了！', '太可怕了！'] },
  zhv: { font: '"Microsoft YaHei"', vertical: true, texts: ['師父，救命！', '你到底想要什麼？', '他被敵人殺死了', '我知道了'] },
  ko: { font: '"Malgun Gothic"', texts: ['너는 누구야?', '빨리 도망쳐!', '내가 반드시 지켜줄게', '고마워요 선생님'] },
  en: { font: '"Comic Sans MS"', texts: ['WHO ARE YOU?', 'RUN AWAY, QUICKLY!', 'I WILL PROTECT YOU NO MATTER WHAT', 'THANK YOU, TEACHER'] },
};
export function draw(key) {
  const p = PAGES[key], c = document.createElement('canvas');
  c.width = 800; c.height = 1150;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 1150);
  const spots = [[30, 30, 740, 340], [30, 390, 360, 360], [410, 390, 360, 360], [30, 770, 740, 350]];
  spots.forEach(([x, y, w, h], i) => {
    const grad = g.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#888'); grad.addColorStop(1, '#ddd');
    g.fillStyle = grad; g.fillRect(x, y, w, h);
    g.strokeStyle = '#000'; g.lineWidth = 4; g.strokeRect(x, y, w, h);
    g.beginPath(); g.arc(x + w * 0.25, y + h * 0.62, 55, 0, 7); g.fillStyle = '#f5e6da'; g.fill(); g.stroke();
    g.fillStyle = '#222'; g.fillRect(x + w * 0.25 - 50, y + h * 0.62 + 55, 100, h * 0.38 - 57);
    const cx = x + w * 0.66, cy = y + h * 0.42, rx = p.vertical ? 88 : 118, ry = p.vertical ? 125 : 95;
    g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3; g.stroke();
    g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const size = 26; g.font = `bold ${size}px ${p.font}`;
    const t = p.texts[i];
    if (p.vertical) {
      const per = 6, cols = Math.ceil(t.length / per);
      [...t].forEach((ch, k) => g.fillText(ch, cx + ((cols - 1) / 2 - Math.floor(k / per)) * 36, cy + ((k % per) - (Math.min(per, t.length) - 1) / 2) * 29));
    } else {
      const units = /[ ]/.test(t) ? t.split(' ').map((s) => s + ' ') : [...t], lines = [''];
      for (const u of units) { if (g.measureText(lines.at(-1) + u).width > 180) lines.push(''); lines[lines.length - 1] += u; }
      lines.forEach((l, k) => g.fillText(l.trim(), cx, cy + (k - (lines.length - 1) / 2) * 36));
    }
  });
  return c;
}
