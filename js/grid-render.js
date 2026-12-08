// 타임라인 표 렌더: 프로젝트별 보기 / 사람별 보기
// 행 종류(data-row): occ(팀원 점유) · rot(반복) · project(서비스 행) · assign(담당 행)
(function (SM) {
  'use strict';

  const U = SM.renderUtil;
  const esc = U.esc;
  const LEFT_COLS = [150, 120, 70, 40]; // 고정 왼쪽 열 폭(css .l1~.l4 left 값과 일치)

  /** 이 팀원의 일정을 칠할 수 있는지: 관리자 = 전원, 편집자 = 본인(ctx.me)만 */
  function paintAttr(ctx, memberId, kind) {
    return ctx.admin || (ctx.me && memberId === ctx.me) ? ` data-paint="${kind}"` : ' data-locked="1"';
  }

  /** 프로젝트 서비스 행의 날짜 셀(IN·서비스 기간 마커) */
  function projectCells(project, ctx) {
    const n = ctx.dates.length;
    const cellMk = new Array(n).fill(null);
    const labelAt = new Array(n).fill(null);
    const first = ctx.dates[0];
    const sorted = [...project.markers].sort((a, b) => (a.type === 'in') - (b.type === 'in')); // IN을 위에
    sorted.forEach((mk) => {
      const s = Math.max(0, SM.date.diffDays(first, mk.start));
      const e = Math.min(n - 1, SM.date.diffDays(first, mk.end || mk.start));
      if (e < 0 || s > n - 1 || s > e) return;
      for (let i = s; i <= e; i++) cellMk[i] = mk;
      if (mk.type === 'live') labelAt[s] = { mk, span: e - s + 1 };
    });
    const taskName = (mk) => (mk.taskId && ctx.idx.taskById.get(mk.taskId) ? `[${ctx.idx.taskById.get(mk.taskId).name}] ` : '');
    return ctx.dates.map((iso, i) => {
      let cls = U.dayClass(iso, ctx);
      const mk = cellMk[i];
      if (!mk) return `<td class="${cls}" data-i="${i}"></td>`;
      const title = `${taskName(mk)}${mk.label || ''}\n${SM.date.label(mk.start)}${mk.end && mk.end !== mk.start ? ' ~ ' + SM.date.label(mk.end) : ''}`;
      if (mk.type === 'in') {
        return `<td class="${cls} mk-in" data-i="${i}" data-mk="${mk.id}" title="${esc(title)}">IN</td>`;
      }
      const color = mk.color || '#F9CB9C';
      const lbl = labelAt[i]
        ? `<span class="bar-lbl" style="width:${labelAt[i].span * ctx.dayWidth - 4}px;color:${U.textColor(color)}">${esc(taskName(mk) + (mk.label || ''))}</span>`
        : '';
      cls += ' mk-live' + U.runClass(cellMk[i - 1] === mk, cellMk[i + 1] === mk);
      return `<td class="${cls}" data-i="${i}" data-mk="${mk.id}" style="background:${color}" title="${esc(title)}">${lbl}</td>`;
    }).join('');
  }

  function daysText(a) {
    const n = a.days.length;
    if (a.estimateDays) return `<span title="등록 ${n}일 / 예상 ${a.estimateDays}일">${n}/${a.estimateDays}</span>`;
    return n ? String(n) : '';
  }

  function sectionRow(title, ctx, frozen) {
    return `<tr class="sec${frozen ? ' frz' : ''}"><td class="l l1 sec-l" colspan="4">${esc(title)}</td><td colspan="${ctx.dates.length}"></td></tr>`;
  }

  /** 팀원 점유 행(paint: 사람 보기에서는 방학 칠하기) */
  function occupancyRow(member, ctx, paintVacation, frozen) {
    const occ = ctx.idx.occupancy.get(member.id);
    let conflicts = 0;
    occ.forEach((list) => { if (list.length > 1) conflicts++; });
    const info = conflicts ? `<span class="warn" title="같은 날 2개 이상 업무">겹침 ${conflicts}일</span>` : '';
    const paint = paintVacation ? paintAttr(ctx, member.id, 'vacation') : '';
    return `<tr class="row-occ${frozen ? ' frz' : ''}" data-row="occ" data-member="${member.id}"${paint}>`
      + `<td class="l l1"><button class="link" data-act="edit-member" data-member="${member.id}">${U.memberChip(member)} ${esc(member.fullName || member.name)}</button></td>`
      + `<td class="l l2 muted">${esc(member.role || '')}</td><td class="l l3">${info}</td>`
      + `<td class="l l4 num">${occ.size || ''}</td>${U.occupancyCells(member, ctx)}</tr>`;
  }

  /** 프로젝트별 보기 */
  function renderProjectView(ctx) {
    const { idx, filter } = ctx;
    // 팀원 현황·반복 일정은 시트처럼 상단 고정(frz)
    let html = sectionRow('팀원 현황 (자동 계산 · 숫자 = 같은 날 겹친 업무 수)', ctx, true);
    idx.members.filter((m) => filter.memberVisible(m.id))
      .forEach((m) => { html += occupancyRow(m, ctx, false, true); });
    ctx.state.settings.rotations.forEach((rot) => {
      html += `<tr class="row-rot frz" data-row="rot"><td class="l l1 rot-l" colspan="4">${esc(rot.name)}</td>${U.rotationCells(rot, ctx)}</tr>`;
    });
    html += sectionRow('프로젝트', ctx);

    idx.projects.forEach((p) => {
      if (!filter.projectVisible(p)) return;
      const tasks = idx.tasksByProject.get(p.id) || [];
      let body = '';
      let total = 0;
      tasks.forEach((t) => {
        const all = idx.assignmentsByTask.get(t.id) || [];
        const rows = all.filter((a) => filter.memberVisible(a.memberId));
        if (all.length && !rows.length) return;
        const taskCell = (first) => (first
          ? `<td class="l l2 task"><button class="link" data-act="edit-task" data-task="${t.id}">${esc(t.name)}</button><button class="mini" data-act="add-assign" data-task="${t.id}" title="이 업무에 담당자 추가">＋담당</button></td>`
          : '<td class="l l2 task"></td>');
        if (!rows.length) {
          body += `<tr class="row-empty"><td class="l l1 pband" style="--pc:${p.color}"></td>${taskCell(true)}<td class="l l3 muted">담당 없음</td><td class="l l4"></td><td colspan="${ctx.dates.length}" class="empty-cells"></td></tr>`;
          return;
        }
        rows.forEach((a, i) => {
          total += a.days.length;
          const member = idx.memberById.get(a.memberId);
          body += `<tr class="row-assign${i === 0 ? ' task-first' : ''}" data-row="assign" data-assignment="${a.id}"${paintAttr(ctx, a.memberId, 'assign')}>`
            + `<td class="l l1 pband" style="--pc:${p.color}"></td>${taskCell(i === 0)}`
            + `<td class="l l3"><button class="link" data-act="edit-assign" data-assignment="${a.id}">${U.memberChip(member)}</button></td>`
            + `<td class="l l4 num">${daysText(a)}</td>${U.assignmentCells(a, ctx)}</tr>`;
        });
      });
      const cat = p.category ? `<span class="cat">${esc(p.category)}</span>` : '';
      html += `<tr class="row-project" data-row="project" data-project="${p.id}"${ctx.admin ? ' data-paint="marker"' : ''}>`
        + `<td class="l l1 pname" style="background:${p.color};color:${U.textColor(p.color)}" title="${esc(p.memo || '')}"><button class="link" data-act="edit-project" data-project="${p.id}">${esc(p.name)}</button></td>`
        + `<td class="l l2">${cat}<button class="mini" data-act="add-task" data-project="${p.id}" title="업무 추가">＋업무</button></td>`
        + `<td class="l l3"></td><td class="l l4 num">${total || ''}</td>${projectCells(p, ctx)}</tr>${body}`;
    });
    return html;
  }

  /** 사람별 보기: 팀원마다 점유 행 + 그 사람의 담당 행들 */
  function renderPersonView(ctx) {
    const { idx, filter } = ctx;
    let html = '';
    idx.members.filter((m) => filter.memberVisible(m.id)).forEach((m) => {
      html += occupancyRow(m, ctx, true);
      const list = (idx.assignmentsByMember.get(m.id) || [])
        .filter((a) => filter.assignmentVisible(a))
        .sort((a, b) => (a.days[0] || '9999').localeCompare(b.days[0] || '9999'));
      list.forEach((a) => {
        const p = idx.projectById.get(a.projectId);
        const t = idx.taskById.get(a.taskId);
        html += `<tr class="row-assign person" data-row="assign" data-assignment="${a.id}"${paintAttr(ctx, a.memberId, 'assign')}>`
          + `<td class="l l1 mband" style="--mc:${m.color}"></td>`
          + `<td class="l l2"><button class="link" data-act="edit-project" data-project="${p.id}"><i class="dot" style="background:${p.color}"></i>${esc(p.name)}</button></td>`
          + `<td class="l l3"><button class="link" data-act="edit-assign" data-assignment="${a.id}">${esc(t.name)}</button></td>`
          + `<td class="l l4 num">${daysText(a)}</td>${U.assignmentCells(a, ctx)}</tr>`;
      });
      if (!list.length) html += `<tr class="row-empty"><td class="l l1 mband" style="--mc:${m.color}"></td><td class="l l2 muted" colspan="3">표시할 업무 없음</td><td colspan="${ctx.dates.length}" class="empty-cells"></td></tr>`;
    });
    return html;
  }

  /** 업무의 전체 일정(담당자 구분 없이 모든 배정 날짜 합집합). 날짜가 없으면 null */
  function taskSpan(task, idx) {
    const days = new Set();
    (idx.assignmentsByTask.get(task.id) || []).forEach((a) => a.days.forEach((d) => days.add(d)));
    if (!days.size) return null;
    const sorted = [...days].sort();
    return { start: sorted[0], end: sorted[sorted.length - 1], count: sorted.length };
  }

  const shortDate = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8))}`;

  /** 로드맵 업무 행의 날짜 셀: 시작~끝을 하나의 막대로(프로젝트 색) */
  function roadmapCells(span, project, task, ctx) {
    const n = ctx.dates.length;
    const first = ctx.dates[0];
    const s = SM.date.diffDays(first, span.start);
    const e = SM.date.diffDays(first, span.end);
    const lo = Math.max(0, s);
    const hi = Math.min(n - 1, e);
    const color = project.color;
    const title = `${project.name} · ${task.name}\n${SM.date.label(span.start)} ~ ${SM.date.label(span.end)} (${span.count}일)`;
    return ctx.dates.map((iso, i) => {
      let cls = U.dayClass(iso, ctx);
      if (i < lo || i > hi) return `<td class="${cls}" data-i="${i}"></td>`;
      cls += ' on rm-bar' + U.runClass(i > lo, i < hi);
      const lbl = i === lo
        ? `<span class="bar-lbl" style="width:${(hi - lo + 1) * ctx.dayWidth - 4}px;color:${U.textColor(color)}">${esc(task.name)}</span>`
        : '';
      return `<td class="${cls}" data-i="${i}" style="background:${color}" title="${esc(title)}">${lbl}</td>`;
    }).join('');
  }

  /** 로드맵 보기: 담당자 없이 프로젝트 → 업무 일정만, 시작일 순(읽기 전용) */
  function renderRoadmapView(ctx) {
    const { idx, filter, today } = ctx;
    const items = [];
    idx.projects.forEach((p) => {
      if (!filter.projectVisible(p)) return;
      const tasks = (idx.tasksByProject.get(p.id) || [])
        .map((t) => ({ t, span: taskSpan(t, idx) }))
        .filter(({ t, span }) => span && filter.taskVisible(p, t) && !(filter.hidePast && span.end < today))
        .sort((a, b) => a.span.start.localeCompare(b.span.start));
      const markerStarts = p.markers.map((m) => m.start);
      if (!tasks.length && !markerStarts.length) return;
      const start = [...tasks.map((x) => x.span.start), ...markerStarts].sort()[0];
      items.push({ p, tasks, start });
    });
    items.sort((a, b) => a.start.localeCompare(b.start));

    let html = '';
    items.forEach(({ p, tasks }) => {
      const total = tasks.reduce((s, x) => s + x.span.count, 0);
      const cat = p.category ? `<span class="cat">${esc(p.category)}</span>` : '';
      html += `<tr class="row-project rm" data-row="project" data-project="${p.id}">`
        + `<td class="l l1 pname" style="background:${p.color};color:${U.textColor(p.color)}" title="${esc(p.memo || '')}"><button class="link" data-act="edit-project" data-project="${p.id}">${esc(p.name)}</button></td>`
        + `<td class="l l2">${cat}</td><td class="l l3"></td><td class="l l4 num">${total || ''}</td>${projectCells(p, ctx)}</tr>`;
      tasks.forEach(({ t, span }, i) => {
        html += `<tr class="row-rm${i === 0 ? ' task-first' : ''}" data-row="roadmap">`
          + `<td class="l l1 pband" style="--pc:${p.color}"></td>`
          + `<td class="l l2 task"><button class="link" data-act="edit-task" data-task="${t.id}">${esc(t.name)}</button></td>`
          + `<td class="l l3 rm-range muted">${shortDate(span.start)}~${shortDate(span.end)}</td>`
          + `<td class="l l4 num">${span.count}</td>${roadmapCells(span, p, t, ctx)}</tr>`;
      });
    });
    if (!html) html = `<tr class="row-empty"><td class="l l1 muted" colspan="4">표시할 일정 없음</td><td colspan="${ctx.dates.length}" class="empty-cells"></td></tr>`;
    return html;
  }

  const VIEWS = {
    project: { titles: ['프로젝트', '업무', '담당', '일'], render: renderProjectView },
    person: { titles: ['팀원', '프로젝트', '업무', '일'], render: renderPersonView },
    roadmap: { titles: ['프로젝트', '업무', '기간', '일'], render: renderRoadmapView },
  };

  /** 표 전체 HTML */
  function renderGrid(ctx) {
    const view = VIEWS[ctx.view] || VIEWS.project;
    const titles = view.titles;
    const body = view.render(ctx);
    // table-layout: fixed + colgroup으로 열 폭 고정(대량 셀 레이아웃 비용 절감)
    const width = LEFT_COLS.reduce((s, w) => s + w, 0) + ctx.dates.length * ctx.dayWidth;
    const cols = LEFT_COLS.map((w) => `<col style="width:${w}px">`).join('')
      + `<col span="${ctx.dates.length}" style="width:${ctx.dayWidth}px">`;
    return `<table class="grid" style="width:${width}px"><colgroup>${cols}</colgroup>${U.headerHtml(ctx, titles)}<tbody>${body}</tbody></table>`;
  }

  SM.renderGrid = renderGrid;
})(window.SM = window.SM || {});
