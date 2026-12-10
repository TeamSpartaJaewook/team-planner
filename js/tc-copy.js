// TC 복사: 클립보드에 글(text/plain) + 이미지 한 장(image/png)을 같이 넣는다
// 이미지는 TC 내용과 첨부 사진을 세로로 이어 붙인 카드 한 장.
// 붙여넣는 곳이 이미지만 받아도 내용이 빠지지 않게 카드 안에도 글을 그린다.
(function (SM) {
  'use strict';

  const W = 1000;
  const PAD = 32;
  const FONT = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';
  const MAX_H = 16000; // 브라우저 캔버스 높이 한계보다 넉넉히 작게

  /** 붙여넣기용 글 */
  function text(info, imageCount) {
    const lines = [
      `[TC] ${info.date} · ${info.type} · 중요도 ${info.priority} · 처리: ${info.status}`,
      `작성자: ${info.author || '—'} / 담당자: ${info.assignee || '—'}`,
      '',
      info.content || '',
    ];
    if (imageCount) lines.push('', `(첨부 사진 ${imageCount}장 — 함께 붙여넣은 이미지 참고)`);
    return lines.join('\n');
  }

  /** 폭에 맞춰 줄바꿈(한글은 글자 단위, 영문은 가능하면 공백에서) */
  function wrap(ctx, str, width) {
    const out = [];
    String(str).split('\n').forEach((para) => {
      let line = '';
      for (const ch of para) {
        const next = line + ch;
        if (ctx.measureText(next).width <= width || !line) { line = next; continue; }
        const sp = line.lastIndexOf(' ');
        if (sp > 0 && line.length - sp < 20) { out.push(line.slice(0, sp)); line = line.slice(sp + 1) + ch; }
        else { out.push(line); line = ch; }
      }
      out.push(line);
    });
    return out;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('사진을 읽지 못했습니다'));
      img.src = src;
    });
  }

  /** 글 + 사진 카드 PNG */
  async function card(info, dataUrls) {
    const imgs = await Promise.all(dataUrls.map(loadImage));
    const inner = W - PAD * 2;
    const c = document.createElement('canvas');
    const g = c.getContext('2d');

    const head = `TC · ${info.date} · ${info.type} · 중요도 ${info.priority} · ${info.status}`;
    const meta = `작성자 ${info.author || '—'}   ·   담당자 ${info.assignee || '—'}`;
    g.font = `22px ${FONT}`;
    const body = wrap(g, info.content || '', inner);
    const LH = 34;

    // 사진 크기(폭 맞춤, 작은 사진은 키우지 않음) → 전체 높이가 한계를 넘으면 함께 줄인다
    let sizes = imgs.map((im) => {
      const w = Math.min(inner, im.naturalWidth);
      return { w, h: Math.round(im.naturalHeight * (w / im.naturalWidth)) };
    });
    const textH = PAD + 34 + 30 + 20 + body.length * LH + 20;
    const imgH = sizes.reduce((s, x) => s + x.h + 16, 0);
    if (textH + imgH + PAD > MAX_H) {
      const k = (MAX_H - textH - PAD - sizes.length * 16) / sizes.reduce((s, x) => s + x.h, 0);
      sizes = sizes.map((x) => ({ w: Math.round(x.w * k), h: Math.round(x.h * k) }));
    }

    c.width = W;
    c.height = Math.ceil(textH + sizes.reduce((s, x) => s + x.h + 16, 0) + PAD - 16);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.textBaseline = 'top';

    let y = PAD;
    g.fillStyle = '#1f2328';
    g.font = `bold 26px ${FONT}`;
    g.fillText(head, PAD, y);
    y += 34;
    g.fillStyle = '#57606a';
    g.font = `20px ${FONT}`;
    g.fillText(meta, PAD, y);
    y += 30;
    g.fillStyle = '#d0d7de';
    g.fillRect(PAD, y + 8, inner, 1);
    y += 20;
    g.fillStyle = '#1f2328';
    g.font = `22px ${FONT}`;
    body.forEach((ln) => { g.fillText(ln, PAD, y + 4); y += LH; });
    y += 20;
    imgs.forEach((im, i) => {
      const s = sizes[i];
      g.drawImage(im, PAD, y, s.w, s.h);
      g.strokeStyle = '#d0d7de';
      g.strokeRect(PAD + 0.5, y + 0.5, s.w - 1, s.h - 1);
      y += s.h + 16;
    });
    return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지 생성 실패'))), 'image/png'));
  }

  /**
   * 클립보드에 쓰기. 클릭 처리 안에서 바로(await 전에) 호출해야 한다 — 사파리는 사용자 동작 직후만 허용.
   * @param info  { date, type, priority, status, author, assignee, content }
   * @param count 첨부 사진 수(TC 기록 기준, 동기적으로 알아야 함)
   * @param imagesPromise  Promise<[{data}]>
   * @returns Promise<{images:number, textOnly:boolean}>
   */
  async function copy(info, count, imagesPromise) {
    const urlsP = count ? imagesPromise.then((l) => l.map((x) => x.data)) : Promise.resolve([]);
    const textP = urlsP.then((u) => new Blob([text(info, u.length)], { type: 'text/plain' }));
    if (count && window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      try {
        const item = new ClipboardItem({
          'text/plain': textP,
          'image/png': urlsP.then((u) => card(info, u)),
        });
        await navigator.clipboard.write([item]);
        return { images: (await urlsP).length, textOnly: false };
      } catch (err) {
        console.warn('[TC 복사] 사진 포함 복사 실패 → 글만 복사', err);
      }
    }
    await navigator.clipboard.writeText(text(info, (await urlsP).length));
    return { images: 0, textOnly: true };
  }

  SM.tcCopy = { text, card, copy };
})(window.SM = window.SM || {});
