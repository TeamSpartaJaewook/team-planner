// 편집 창 공용: <dialog> 하나를 재사용한다
(function (SM) {
  'use strict';

  const esc = (s) => SM.renderUtil.esc(s);

  /**
   * 편집 창 열기
   * @param {object} o { title, body(html), wide, onMount(root), buttons:[{label, kind, onClick(root) → false면 안 닫음}] }
   */
  function open(o) {
    const dlg = document.getElementById('dlg');
    if (dlg.open) dlg.close();
    dlg.className = o.wide ? 'wide' : '';
    const buttons = (o.buttons || []).map((b, i) =>
      `<button type="button" class="btn ${b.kind || ''}" data-bi="${i}">${esc(b.label)}</button>`).join('');
    dlg.innerHTML = `<form method="dialog" class="dlg-form"><header><h2>${esc(o.title)}</h2>`
      + '<button type="button" class="x" data-close aria-label="닫기">×</button></header>'
      + `<div class="dlg-body">${o.body}</div><footer>${buttons}</footer></form>`;
    const root = dlg.querySelector('.dlg-form');
    root.addEventListener('submit', (e) => e.preventDefault());
    root.querySelector('[data-close]').addEventListener('click', () => dlg.close());
    root.querySelectorAll('[data-bi]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = o.buttons[Number(btn.dataset.bi)];
        if (b.onClick && b.onClick(root) === false) return;
        dlg.close();
      });
    });
    // Enter = 첫 번째 primary 버튼
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA' || e.isComposing) return;
      const primary = root.querySelector('.btn.primary');
      if (primary) { e.preventDefault(); primary.click(); }
    });
    if (o.onMount) o.onMount(root);
    dlg.showModal();
    const first = root.querySelector('.dlg-body input, .dlg-body select, .dlg-body textarea');
    if (first) first.focus();
  }

  /** 라벨 + 입력 한 줄 */
  function field(label, inputHtml) {
    return `<label class="field"><span>${esc(label)}</span>${inputHtml}</label>`;
  }

  function input(name, value, type = 'text', extra = '') {
    return `<input name="${name}" type="${type}" value="${esc(value ?? '')}" ${extra}>`;
  }

  function select(name, options, value) {
    const opts = options.map((o) =>
      `<option value="${esc(o.value)}"${o.value === value ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
    return `<select name="${name}">${opts}</select>`;
  }

  function memberOptions(idx) {
    return idx.members.map((m) => ({ value: m.id, label: `${m.name}${m.fullName && m.fullName !== m.name ? ` (${m.fullName})` : ''}` }));
  }

  /** 폼 값 읽기 */
  function val(root, name) {
    const el = root.querySelector(`[name="${name}"]`);
    if (!el) throw new Error(`필드 ${name} 없음`);
    return el.value.trim();
  }

  /** 짧은 확인 창 */
  function confirm(title, message, okLabel, onOk) {
    open({
      title,
      body: `<p class="msg">${esc(message)}</p>`,
      buttons: [{ label: '취소' }, { label: okLabel, kind: 'danger', onClick: onOk }],
    });
  }

  SM.dialog = { open, field, input, select, memberOptions, val, confirm };
})(window.SM = window.SM || {});
