// 화면 필터: 팀원 선택·검색어·지난 일정 숨기기 → 렌더러가 쓰는 판정 함수 묶음
(function (SM) {
  'use strict';

  /**
   * @param idx  model.buildIndex 결과
   * @param ui   { members: [], search: '', hidePast: bool }
   * @param today 'YYYY-MM-DD'
   */
  function makeFilter(idx, ui, today) {
    const sel = new Set(ui.members.filter((id) => idx.memberById.has(id)));
    const q = ui.search.trim().toLowerCase();
    const textHit = (p, t) => !q || p.name.toLowerCase().includes(q) || (t && t.name.toLowerCase().includes(q));
    return {
      hidePast: !!ui.hidePast,
      memberVisible: (id) => sel.size === 0 || sel.has(id),
      /** 검색어가 프로젝트명에 걸리면 그 업무 전부, 아니면 업무명으로 판정 */
      taskVisible: (p, t) => textHit(p, t),
      projectVisible(p) {
        const tasks = idx.tasksByProject.get(p.id) || [];
        if (q && !textHit(p) && !tasks.some((t) => textHit(p, t))) return false;
        if (ui.hidePast) {
          const last = SM.model.projectLastDate(p, idx);
          if (last && last < today) return false;
        }
        if (sel.size === 0) return true;
        return tasks.some((t) => (idx.assignmentsByTask.get(t.id) || []).some((a) => sel.has(a.memberId)));
      },
      assignmentVisible(a) {
        if (q && !textHit(idx.projectById.get(a.projectId), idx.taskById.get(a.taskId))) return false;
        if (ui.hidePast && a.days.length && a.days[a.days.length - 1] < today) return false;
        return true;
      },
    };
  }

  SM.makeFilter = makeFilter;
})(window.SM = window.SM || {});
