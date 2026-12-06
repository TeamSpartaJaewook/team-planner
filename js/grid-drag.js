// 드래그 칠하기: 빈 칸에서 시작 → 구간 등록, 칠해진 칸에서 시작 → 구간 해제
// 행의 data-paint 값으로 동작 결정: assign(담당 일정) · vacation(방학) · marker(IN/서비스 기간)
(function (SM) {
  'use strict';

  const EDGE = 48;        // 오른쪽 가장자리 자동 스크롤 감지 폭(px)
  const EDGE_STEP = 24;
  const LEFT_FIXED = 380; // 고정 왼쪽 열 폭: 이 위에 커서가 있을 때만 왼쪽 자동 스크롤

  /**
   * @param {HTMLElement} scrollEl 표를 감싼 스크롤 영역
   * @param {object} opts { getCtx(), onAssign(id,dates,add), onVacation(memberId,dates,add),
   *                        onMarkerRange(projectId,start,end), onMarkerClick(projectId,markerId) }
   */
  function attachDrag(scrollEl, opts) {
    let drag = null;

    function cellsOf(tr) {
      return tr.querySelectorAll('td.d');
    }

    function selectedIndexes() {
      const lo = Math.min(drag.start, drag.cur);
      const hi = Math.max(drag.start, drag.cur);
      const ctx = opts.getCtx();
      const out = [];
      for (let i = lo; i <= hi; i++) {
        const skip = drag.add && drag.paint !== 'marker' && ctx.skipOff && SM.model.isOffDay(ctx.dates[i], ctx.idx);
        if (!skip) out.push(i);
      }
      return out;
    }

    function clearPreview() {
      drag.marked.forEach((td) => td.classList.remove('pv-add', 'pv-del'));
      drag.marked = [];
    }

    function preview() {
      clearPreview();
      const cls = drag.add ? 'pv-add' : 'pv-del';
      selectedIndexes().forEach((i) => {
        const td = drag.cells[i];
        td.classList.add(cls);
        drag.marked.push(td);
      });
    }

    function onDown(e) {
      if (e.button !== 0) return;
      const td = e.target.closest('td.d');
      if (!td || !td.dataset.i) return;
      const tr = td.parentElement;
      const paint = tr.dataset.paint;
      if (!paint) {
        if (tr.dataset.locked && opts.onLocked) opts.onLocked();
        return;
      }
      e.preventDefault();
      let add = true;
      if (paint === 'assign') add = !td.classList.contains('on');
      else if (paint === 'vacation') add = !td.classList.contains('vac');
      const i = Number(td.dataset.i);
      drag = { tr, paint, add, start: i, cur: i, mk: td.dataset.mk || null, cells: cellsOf(tr), marked: [] };
      document.body.classList.add('dragging');
      preview();
    }

    function onMove(e) {
      if (!drag) return;
      const rect = scrollEl.getBoundingClientRect();
      if (e.clientX > rect.right - EDGE) scrollEl.scrollLeft += EDGE_STEP;
      else if (e.clientX < rect.left + LEFT_FIXED && scrollEl.scrollLeft > 0) scrollEl.scrollLeft -= EDGE_STEP;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const td = el && el.closest('td.d');
      if (!td || !td.dataset.i) return; // 다른 행이어도 같은 열 번호로 해석
      const i = Number(td.dataset.i);
      if (i === drag.cur) return;
      drag.cur = i;
      preview();
    }

    function finish(apply) {
      if (!drag) return;
      const d = drag;
      const indexes = selectedIndexes();
      clearPreview();
      drag = null;
      document.body.classList.remove('dragging');
      if (!apply) return;
      const ctx = opts.getCtx();
      const dates = indexes.map((i) => ctx.dates[i]);
      if (d.paint === 'marker') {
        const projectId = d.tr.dataset.project;
        if (d.mk && d.start === d.cur) opts.onMarkerClick(projectId, d.mk);
        else opts.onMarkerRange(projectId, ctx.dates[Math.min(d.start, d.cur)], ctx.dates[Math.max(d.start, d.cur)]);
        return;
      }
      if (!dates.length) return;
      if (d.paint === 'assign') opts.onAssign(d.tr.dataset.assignment, dates, d.add);
      else if (d.paint === 'vacation') opts.onVacation(d.tr.dataset.member, dates, d.add);
    }

    scrollEl.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', () => finish(true));
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(false); });
  }

  SM.attachDrag = attachDrag;
})(window.SM = window.SM || {});
