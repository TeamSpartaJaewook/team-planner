// 시트 → 웹 반영(3-way): 지난 동기화 시트(base) 대비 '시트에서 바뀐 것'만 웹 데이터에 적용
//   - 시트에서 추가된 칸/항목 → 웹에 추가, 시트에서 지워진 칸/항목 → 웹에서 삭제
//   - 웹에서만 고친 것은 유지. base에 있는데 웹에 없는 항목(웹에서 지움)은 되살리지 않음
//   - 같은 항목 판별은 이름: 프로젝트명 / 프로젝트+업무명 / 업무+담당자 / 마커 종류+시작일+업무
//   - 팀원은 추가·방학만 반영(색·메일·순서는 웹에서 관리)
(function (SM) {
  'use strict';

  const EMPTY = { members: [], projects: [] };
  const COLS = ['members', 'projects', 'tasks', 'assignments'];

  function nextOrder(list) {
    return list.length ? Math.max(...list.map((x) => x.order || 0)) + 1 : 0;
  }

  /** 날짜 집합 3-way: (웹 ∪ 시트추가) − 시트삭제 */
  function mergeDays(cur, base, next) {
    const b = new Set(base);
    const n = new Set(next);
    const out = new Set(cur);
    let add = 0;
    let del = 0;
    n.forEach((d) => { if (!b.has(d) && !out.has(d)) { out.add(d); add += 1; } });
    b.forEach((d) => { if (!n.has(d) && out.has(d)) { out.delete(d); del += 1; } });
    return { days: [...out].sort(), add, del };
  }

  /**
   * @param state 웹 현재 상태(빈 DB면 settings 없음)
   * @param base 지난 동기화 때의 파싱 결과(없으면 null → 시트 내용을 전부 새로 반영)
   * @param next 이번 파싱 결과(SM.parseSheet)
   * @param defaults 새 settings가 필요할 때 쓸 기본값(공휴일 등)
   * @returns { state, summary, skipped, changed }
   */
  function mergeSheet(state, base, next, defaults) {
    const s = SM.store.clone(state);
    COLS.forEach((k) => { s[k] = s[k] || []; });
    const B = base || EMPTY;
    const newId = SM.store.newId;
    const sum = { memberAdd: 0, vacAdd: 0, vacDel: 0, projectAdd: 0, projectUpd: 0, projectDel: 0,
      taskAdd: 0, taskDel: 0, assignAdd: 0, assignDel: 0, cellAdd: 0, cellDel: 0, markerAdd: 0, markerUpd: 0, markerDel: 0 };
    const skipped = [];
    const byName = (list, name) => list.find((x) => x.name === name);

    // ---- 팀원 ----
    next.members.forEach((nm) => {
      const bm = byName(B.members, nm.name);
      let wm = byName(s.members, nm.name);
      if (!wm) {
        if (bm) { skipped.push(`팀원 '${nm.name}' (웹에서 삭제됨)`); return; }
        wm = { id: newId('m'), name: nm.name, fullName: nm.fullName, color: nm.color || '#CCCCCC', role: '', email: '', order: nextOrder(s.members), vacationDays: [] };
        s.members.push(wm);
        sum.memberAdd += 1;
      }
      const r = mergeDays(wm.vacationDays || [], bm ? bm.vacationDays : [], nm.vacationDays);
      wm.vacationDays = r.days;
      sum.vacAdd += r.add;
      sum.vacDel += r.del;
    });

    // ---- 삭제 헬퍼 ----
    const dropTask = (t) => {
      sum.assignDel += s.assignments.filter((a) => a.taskId === t.id).length;
      s.assignments = s.assignments.filter((a) => a.taskId !== t.id);
      s.tasks = s.tasks.filter((x) => x.id !== t.id);
    };
    const dropProject = (p) => {
      s.tasks.filter((t) => t.projectId === p.id).forEach(dropTask);
      s.projects = s.projects.filter((x) => x.id !== p.id);
    };

    // ---- 프로젝트 ----
    const nextNames = new Set(next.projects.map((p) => p.name));
    B.projects.forEach((bp) => {
      const wp = nextNames.has(bp.name) ? null : byName(s.projects, bp.name);
      if (wp) { dropProject(wp); sum.projectDel += 1; }
    });
    next.projects.forEach((np) => {
      const bp = byName(B.projects, np.name);
      let wp = byName(s.projects, np.name);
      if (!wp) {
        if (bp) { skipped.push(`프로젝트 '${np.name}' (웹에서 삭제됨)`); return; }
        wp = { id: newId('p'), name: np.name, color: np.color || '#EEEEEE', category: np.category, memo: np.memo, markers: [], order: nextOrder(s.projects) };
        s.projects.push(wp);
        sum.projectAdd += 1;
      } else {
        // base 없으면 값이 있는 칸만, base 있으면 시트에서 바뀐 칸만
        const upd = ['color', 'category', 'memo'].filter((k) => (bp ? bp[k] !== np[k] : !!np[k]) && np[k] !== null && wp[k] !== np[k]);
        upd.forEach((k) => { wp[k] = np[k]; });
        if (upd.length) sum.projectUpd += 1;
      }
      mergeTasks(wp, np, bp);
      mergeMarkers(wp, np, bp);
    });

    function mergeTasks(wp, np, bp) {
      const bTasks = bp ? bp.tasks : [];
      const nNames = new Set(np.tasks.map((t) => t.name));
      const wTask = (name) => s.tasks.find((t) => t.projectId === wp.id && t.name === name);
      bTasks.forEach((bt) => {
        const wt = nNames.has(bt.name) ? null : wTask(bt.name);
        if (wt) { dropTask(wt); sum.taskDel += 1; }
      });
      np.tasks.forEach((nt) => {
        const bt = byName(bTasks, nt.name);
        let wt = wTask(nt.name);
        if (!wt) {
          if (bt) { skipped.push(`업무 '${np.name} / ${nt.name}' (웹에서 삭제됨)`); return; }
          wt = { id: newId('t'), projectId: wp.id, name: nt.name, order: nextOrder(s.tasks.filter((t) => t.projectId === wp.id)) };
          s.tasks.push(wt);
          sum.taskAdd += 1;
        }
        mergeAssigns(wp, wt, nt, bt);
      });
    }

    function mergeAssigns(wp, wt, nt, bt) {
      const bAs = bt ? bt.assigns : [];
      const mById = new Map(s.members.map((m) => [m.id, m]));
      const nMembers = new Set(nt.assigns.map((a) => a.member));
      const wAssign = (name) => s.assignments.find((a) => a.taskId === wt.id && (mById.get(a.memberId) || {}).name === name);
      bAs.forEach((ba) => {
        const wa = nMembers.has(ba.member) ? null : wAssign(ba.member);
        if (wa) { s.assignments = s.assignments.filter((a) => a !== wa); sum.assignDel += 1; }
      });
      nt.assigns.forEach((na) => {
        const ba = bAs.find((a) => a.member === na.member);
        const member = byName(s.members, na.member);
        if (!member) { skipped.push(`담당 '${wt.name} / ${na.member}' (웹에 팀원 없음)`); return; }
        let wa = wAssign(na.member);
        if (!wa) {
          if (ba) { skipped.push(`담당 '${wt.name} / ${na.member}' (웹에서 삭제됨)`); return; }
          wa = { id: newId('a'), projectId: wp.id, taskId: wt.id, memberId: member.id, days: [], estimateDays: null, order: nextOrder(s.assignments.filter((a) => a.taskId === wt.id)) };
          s.assignments.push(wa);
          sum.assignAdd += 1;
        }
        const r = mergeDays(wa.days, ba ? ba.days : [], na.days);
        wa.days = r.days;
        sum.cellAdd += r.add;
        sum.cellDel += r.del;
        const estChanged = ba ? ba.estimateDays !== na.estimateDays : na.estimateDays !== null;
        if (estChanged) wa.estimateDays = na.estimateDays;
      });
    }

    function mergeMarkers(wp, np, bp) {
      const taskName = (id) => { const t = s.tasks.find((x) => x.id === id); return t ? t.name : ''; };
      const key = (m) => `${m.type}|${m.start}|${m.task || ''}`;
      const wKey = (m) => `${m.type}|${m.start}|${m.taskId ? taskName(m.taskId) : ''}`;
      const bMarks = bp ? bp.markers : [];
      const nKeys = new Set(np.markers.map(key));
      bMarks.forEach((bm) => {
        const k = key(bm);
        if (nKeys.has(k) || !wp.markers.some((m) => wKey(m) === k)) return;
        wp.markers = wp.markers.filter((m) => wKey(m) !== k);
        sum.markerDel += 1;
      });
      np.markers.forEach((nm) => {
        const k = key(nm);
        const bm = bMarks.find((m) => key(m) === k);
        const wm = wp.markers.find((m) => wKey(m) === k);
        if (!wm) {
          if (bm) return; // 웹에서 지운 마커는 되살리지 않음
          const mk = { id: newId('mk'), type: nm.type, start: nm.start, end: nm.end, label: nm.label };
          if (nm.color) mk.color = nm.color;
          const t = nm.task && s.tasks.find((x) => x.projectId === wp.id && x.name === nm.task);
          if (t) mk.taskId = t.id;
          wp.markers.push(mk);
          sum.markerAdd += 1;
          return;
        }
        const upd = ['end', 'label', 'color'].filter((f) => (bm ? bm[f] !== nm[f] : true) && nm[f] !== null && wm[f] !== nm[f]);
        upd.forEach((f) => { wm[f] = nm[f]; });
        if (upd.length) sum.markerUpd += 1;
      });
    }

    fitSettings(s, next, defaults);
    const changed = Object.values(sum).some((v) => v > 0);
    return { state: s, summary: sum, skipped, changed };
  }

  /** settings 없으면 만들고, 시트 일정이 기간 밖이면 기간을 넓힌다 */
  function fitSettings(s, next, defaults) {
    const days = [...s.assignments.flatMap((a) => a.days), ...s.members.flatMap((m) => m.vacationDays || []),
      ...s.projects.flatMap((p) => p.markers.flatMap((m) => [m.start, m.end]))].sort();
    const lo = days[0] || next.dateMin;
    const hi = days[days.length - 1] || next.dateMax;
    if (!s.settings) {
      const d = defaults || {};
      // 새 설정의 표시 기간 = 시트 날짜 머리글 범위
      s.settings = { rangeStart: next.dateMin || lo, rangeEnd: next.dateMax || hi, holidays: d.holidays || [], rotations: d.rotations || [], workTypes: d.workTypes || [] };
      return;
    }
    if (lo && lo < s.settings.rangeStart) s.settings.rangeStart = lo;
    if (hi && hi > s.settings.rangeEnd) s.settings.rangeEnd = hi;
  }

  SM.mergeSheet = mergeSheet;
})(window.SM = window.SM || {});
