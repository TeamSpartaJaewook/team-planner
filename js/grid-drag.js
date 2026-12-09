// 드래그 칠하기·이동
// 행의 data-paint 값으로 동작 결정: assign(담당 일정) · vacation(방학) · marker(IN/서비스 기간)
//  - 빈 칸에서 시작 → 구간 등록
//  - 막대(서비스 기간·IN·담당 일정) 위에서 시작 → 막대를 통째로 이동 (안 움직이고 떼면 기존 클릭 동작)
//  - 담당 막대에서 Option(Alt)+드래그 → 구간 해제(지우개)
(function (SM) {
  'use strict';

  const EDGE = 48;        // 오른쪽 가장자리 자동 스크롤 감지 폭(px)
  const EDGE_STEP = 24;
  const LEFT_FIXED = 380; // 고정 왼쪽 열 폭: 이 위에 커서가 있을 때만 왼쪽 자동 스크롤
  const MAX_GAP = 7;      // 막대 묶음 판단 시 건너뛸 수 있는 연속 휴무일 수

  /** 휴무일을 건너뛰며 근무일 기준으로 n일 이동 */
  function shiftWork(iso, n, idx) {
    let d = iso;
    const step = n < 0 ? -1 : 1;
    let left = Math.abs(n);
    while (left > 0) {
      d = SM.date.addDays(d, step);
      if (!SM.model.isOffDay(d, idx)) left--;
    }
    return d;
  }

  /** a → b 사이 근무일 수(부호 있음). b가 휴무일이면 그 직전 근무일까지 센 것과 같다 */
  function workDelta(a, b, idx) {
    const sign = b < a ? -1 : 1;
    let n = 0;
    for (let d = a; d !== b;) {
      d = SM.date.addDays(d, sign);
      if (!SM.model.isOffDay(d, idx)) n++;
    }
    return sign * n;
  }

  /** 잡은 날짜가 속한 막대 묶음: 연속된 일정 + 그 사이 휴무일(주말·공휴일)만 낀 구간 */
  function segmentOf(days, grab, idx) {
    const set = new Set(days);
    const out = [grab];
    [-1, 1].forEach((step) => {
      let d = grab;
      let gap = 0;
      for (;;) {
        d = SM.date.addDays(d, step);
        if (set.has(d)) { out.push(d); gap = 0; continue; }
        if (SM.model.isOffDay(d, idx) && ++gap <= MAX_GAP) continue;
        break;
      }
    });
    return out.sort();
  }

  /**
   * @param {HTMLElement} scrollEl 표를 감싼 스크롤 영역
   * @param {object} opts { getCtx(), onAssign(id,dates,add), onVacation(memberId,dates,add),
   *                        onMarkerRange(projectId,start,end), onMarkerClick(projectId,markerId),
   *                        onMoveAssign(id,fromDates,toDates), onMoveMarker(projectId,markerId,start,end) }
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
      drag.marked.forEach((td) => td.classList.remove('pv-add', 'pv-del', 'pv-src'));
      drag.marked = [];
    }

    function mark(i, cls) {
      const td = drag.cells[i];
      if (!td) return;
      td.classList.add(cls);
      drag.marked.push(td);
    }

    /** 이동 결과 날짜 목록(이동 모드) */
    function movedDates() {
      const ctx = opts.getCtx();
      const from = ctx.dates[drag.start];
      const to = ctx.dates[drag.cur];
      if (drag.paint === 'marker') {
        const n = drag.cur - drag.start;
        const mk = drag.marker;
        return { start: SM.date.addDays(mk.start, n), end: SM.date.addDays(mk.end || mk.start, n) };
      }
      if (ctx.skipOff) {
        const n = workDelta(from, to, ctx.idx);
        return drag.segment.map((d) => shiftWork(d, n, ctx.idx));
      }
      const n = SM.date.diffDays(from, to);
      return drag.segment.map((d) => SM.date.addDays(d, n));
    }

    function indexOf(ctx, iso) {
      const i = SM.date.diffDays(ctx.dates[0], iso);
      return i >= 0 && i < ctx.dates.length ? i : -1;
    }

    function preview() {
      clearPreview();
      if (drag.mode !== 'move') {
        const cls = drag.add ? 'pv-add' : 'pv-del';
        selectedIndexes().forEach((i) => mark(i, cls));
        return;
      }
      if (drag.cur === drag.start) return; // 아직 안 움직임: 클릭일 수 있음
      const ctx = opts.getCtx();
      drag.srcIdx.forEach((i) => mark(i, 'pv-src'));
      if (drag.paint === 'marker') {
        const r = movedDates();
        ctx.dates.forEach((iso, i) => { if (iso >= r.start && iso <= r.end) mark(i, 'pv-add'); });
        return;
      }
      movedDates().forEach((d) => { const i = indexOf(ctx, d); if (i >= 0) mark(i, 'pv-add'); });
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
      const ctx = opts.getCtx();
      const i = Number(td.dataset.i);
      drag = { tr, paint, mode: 'paint', add: true, start: i, cur: i, mk: td.dataset.mk || null, cells: cellsOf(tr), marked: [] };

      if (paint === 'marker' && drag.mk) {
        const p = ctx.idx.projectById.get(tr.dataset.project);
        drag.marker = p && p.markers.find((x) => x.id === drag.mk);
        if (drag.marker) {
          drag.mode = 'move';
          drag.srcIdx = [...drag.cells].filter((c) => c.dataset.mk === drag.mk).map((c) => Number(c.dataset.i));
        }
      } else if (paint === 'assign' && td.classList.contains('on') && !e.altKey) {
        const a = ctx.state.assignments.find((x) => x.id === tr.dataset.assignment);
        if (a) {
          drag.mode = 'move';
          drag.segment = segmentOf(a.days, ctx.dates[i], ctx.idx);
          drag.srcIdx = drag.segment.map((d) => indexOf(ctx, d)).filter((x) => x >= 0);
        }
      }

      if (drag.mode === 'paint') {
        if (paint === 'assign') drag.add = !td.classList.contains('on');
        else if (paint === 'vacation') drag.add = !td.classList.contains('vac');
      }
      document.body.classList.add('dragging');
      if (drag.mode === 'move') document.body.classList.add('moving');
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
      const moved = d.mode === 'move' && d.cur !== d.start ? movedDates() : null;
      clearPreview();
      drag = null;
      document.body.classList.remove('dragging', 'moving');
      if (!apply) return;
      const ctx = opts.getCtx();

      if (d.mode === 'move') {
        if (d.paint === 'marker') {
          const projectId = d.tr.dataset.project;
          if (!moved) opts.onMarkerClick(projectId, d.mk);
          else opts.onMoveMarker(projectId, d.mk, moved.start, moved.end);
          return;
        }
        // 담당 막대: 안 움직이고 떼면 그 하루 해제(기존 클릭 동작)
        if (!moved) opts.onAssign(d.tr.dataset.assignment, [ctx.dates[d.start]], false);
        else opts.onMoveAssign(d.tr.dataset.assignment, d.segment, moved);
        return;
      }

      const dates = indexes.map((i) => ctx.dates[i]);
      if (d.paint === 'marker') {
        opts.onMarkerRange(d.tr.dataset.project, ctx.dates[Math.min(d.start, d.cur)], ctx.dates[Math.max(d.start, d.cur)]);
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
  SM.dragUtil = { shiftWork, workDelta, segmentOf };
})(window.SM = window.SM || {});
