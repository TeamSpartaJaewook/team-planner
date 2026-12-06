// 파생 데이터: 상태(state)에서 화면에 필요한 색인·점유 현황을 계산한다(저장하지 않음)
(function (SM) {
  'use strict';

  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);

  function groupBy(list, key) {
    const map = new Map();
    list.forEach((item) => {
      const k = item[key];
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(item);
    });
    map.forEach((arr) => arr.sort(byOrder));
    return map;
  }

  /**
   * 상태 → 색인
   * occupancy: memberId → Map(date → [assignment])   (팀원별 날짜 점유, 겹침 판정용)
   */
  function buildIndex(state) {
    const members = [...state.members].sort(byOrder);
    const projects = [...state.projects].sort(byOrder);
    const memberById = new Map(members.map((m) => [m.id, m]));
    const projectById = new Map(projects.map((p) => [p.id, p]));
    const taskById = new Map(state.tasks.map((t) => [t.id, t]));
    const tasksByProject = groupBy(state.tasks, 'projectId');
    const assignmentsByTask = groupBy(state.assignments, 'taskId');
    const assignmentsByMember = groupBy(state.assignments, 'memberId');

    const occupancy = new Map(members.map((m) => [m.id, new Map()]));
    state.assignments.forEach((a) => {
      const occ = occupancy.get(a.memberId);
      if (!occ) throw new Error(`배정 ${a.id}의 팀원 ${a.memberId}가 없습니다`);
      a.days.forEach((d) => {
        if (!occ.has(d)) occ.set(d, []);
        occ.get(d).push(a);
      });
    });

    const vacation = new Map(members.map((m) => [m.id, new Set(m.vacationDays || [])]));
    const holidays = new Map(state.settings.holidays.map((h) => [h.date, h.name]));

    return {
      members, projects, memberById, projectById, taskById,
      tasksByProject, assignmentsByTask, assignmentsByMember,
      occupancy, vacation, holidays,
    };
  }

  /** 프로젝트의 가장 늦은 날짜(배정·마커 포함). 없으면 null */
  function projectLastDate(project, idx) {
    let last = null;
    const bump = (d) => { if (d && (!last || d > last)) last = d; };
    project.markers.forEach((m) => bump(m.end || m.start));
    (idx.tasksByProject.get(project.id) || []).forEach((t) => {
      (idx.assignmentsByTask.get(t.id) || []).forEach((a) => a.days.forEach(bump));
    });
    return last;
  }

  /** 반복 일정(원소랭킹 등)의 해당 날짜 정보. 시작 전이면 null */
  function rotationAt(rotation, iso) {
    const diff = SM.date.diffDays(rotation.start, iso);
    if (diff < 0) return null;
    const cycle = Math.floor(diff / rotation.periodDays);
    const i = cycle % rotation.labels.length;
    return { label: rotation.labels[i], color: rotation.colors[i], isStart: diff % rotation.periodDays === 0 };
  }

  /** 휴무일(주말·공휴일) 여부 */
  function isOffDay(iso, idx) {
    return SM.date.isWeekend(iso) || idx.holidays.has(iso);
  }

  /** 배정의 '프로젝트 · 업무' 표기 */
  function assignmentTitle(a, idx) {
    const task = idx.taskById.get(a.taskId);
    const project = idx.projectById.get(a.projectId);
    return `${project ? project.name : '?'} · ${task ? task.name : '?'}`;
  }

  SM.model = { buildIndex, projectLastDate, rotationAt, isOffDay, assignmentTitle, byOrder };
})(window.SM = window.SM || {});
