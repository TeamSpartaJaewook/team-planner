// 상태 변경 액션: 모든 쓰기는 여기서 store.mutate()를 통해서만 일어난다
(function (SM) {
  'use strict';

  const { newId } = SM.store;

  function find(list, id) {
    const item = list.find((x) => x.id === id);
    if (!item) throw new Error(`id ${id}를 찾을 수 없습니다`);
    return item;
  }

  function nextOrder(list) {
    return list.reduce((m, x) => Math.max(m, x.order ?? 0), -1) + 1;
  }

  /** 정렬된 목록에서 한 칸 위/아래로 이동(order 값 교환) */
  function moveInList(list, id, dir) {
    const sorted = [...list].sort(SM.model.byOrder);
    sorted.forEach((x, i) => { x.order = i; });
    const i = sorted.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= sorted.length) return;
    [sorted[i].order, sorted[j].order] = [sorted[j].order, sorted[i].order];
  }

  function toggleDays(arr, dates, add) {
    const set = new Set(arr);
    dates.forEach((d) => (add ? set.add(d) : set.delete(d)));
    return [...set].sort();
  }

  function createActions(store) {
    const m = (label, fn) => store.mutate(label, fn);

    return {
      // ---- 일정(배정 날짜) ----
      setAssignmentDays(assignmentId, dates, add) {
        m(add ? '일정 등록' : '일정 해제', (s) => {
          const a = find(s.assignments, assignmentId);
          a.days = toggleDays(a.days, dates, add);
        });
      },
      /** 담당 막대 이동: from 날짜들을 빼고 to 날짜들을 넣는다(되돌리기 1회) */
      moveAssignmentDays(assignmentId, from, to) {
        m('일정 이동', (s) => {
          const a = find(s.assignments, assignmentId);
          a.days = toggleDays(toggleDays(a.days, from, false), to, true);
        });
      },
      setVacationDays(memberId, dates, add) {
        m(add ? '방학 등록' : '방학 해제', (s) => {
          const mem = find(s.members, memberId);
          mem.vacationDays = toggleDays(mem.vacationDays || [], dates, add);
        });
      },

      // ---- 프로젝트 ----
      addProject(fields) {
        const id = newId('p');
        m('프로젝트 추가', (s) => {
          s.projects.push({ id, name: '새 프로젝트', color: '#D9EAD3', category: '서비스', memo: '',
            markers: [], order: nextOrder(s.projects), ...fields });
        });
        return id;
      },
      updateProject(id, fields) {
        m('프로젝트 수정', (s) => Object.assign(find(s.projects, id), fields));
      },
      deleteProject(id) {
        m('프로젝트 삭제', (s) => {
          s.projects = s.projects.filter((p) => p.id !== id);
          s.tasks = s.tasks.filter((t) => t.projectId !== id);
          s.assignments = s.assignments.filter((a) => a.projectId !== id);
        });
      },
      moveProject(id, dir) {
        m('프로젝트 순서 변경', (s) => moveInList(s.projects, id, dir));
      },

      // ---- 마커(IN·서비스 기간) ----
      addMarker(projectId, marker) {
        m('마커 추가', (s) => find(s.projects, projectId).markers.push({ id: newId('mk'), ...marker }));
      },
      updateMarker(projectId, markerId, fields) {
        m('마커 수정', (s) => Object.assign(find(find(s.projects, projectId).markers, markerId), fields));
      },
      removeMarker(projectId, markerId) {
        m('마커 삭제', (s) => {
          const p = find(s.projects, projectId);
          p.markers = p.markers.filter((x) => x.id !== markerId);
        });
      },

      // ---- 업무 ----
      /** 업무 추가 + 담당자 배정을 한 번에(되돌리기 1회로 묶음) */
      addTask(projectId, name, memberIds = []) {
        const id = newId('t');
        m('업무 추가', (s) => {
          const siblings = s.tasks.filter((t) => t.projectId === projectId);
          s.tasks.push({ id, projectId, name, order: nextOrder(siblings) });
          memberIds.forEach((memberId, i) => {
            s.assignments.push({ id: newId('a'), projectId, taskId: id, memberId, days: [], estimateDays: null, order: i });
          });
        });
        return id;
      },
      /** 업무 이름 + 담당자 목록 동기화(빠진 담당자는 일정째 삭제) */
      updateTask(id, name, memberIds) {
        m('업무 수정', (s) => {
          const task = find(s.tasks, id);
          task.name = name;
          const want = new Set(memberIds);
          s.assignments = s.assignments.filter((a) => a.taskId !== id || want.has(a.memberId));
          const have = new Set(s.assignments.filter((a) => a.taskId === id).map((a) => a.memberId));
          let order = nextOrder(s.assignments.filter((a) => a.taskId === id));
          memberIds.forEach((memberId) => {
            if (have.has(memberId)) return;
            s.assignments.push({ id: newId('a'), projectId: task.projectId, taskId: id, memberId, days: [], estimateDays: null, order: order++ });
          });
        });
      },
      deleteTask(id) {
        m('업무 삭제', (s) => {
          s.tasks = s.tasks.filter((t) => t.id !== id);
          s.assignments = s.assignments.filter((a) => a.taskId !== id);
        });
      },
      moveTask(id, dir) {
        m('업무 순서 변경', (s) => {
          const t = find(s.tasks, id);
          moveInList(s.tasks.filter((x) => x.projectId === t.projectId), id, dir);
        });
      },

      // ---- 담당(배정) ----
      addAssignment(taskId, memberId) {
        const id = newId('a');
        m('담당자 추가', (s) => {
          const task = find(s.tasks, taskId);
          const siblings = s.assignments.filter((a) => a.taskId === taskId);
          s.assignments.push({ id, projectId: task.projectId, taskId, memberId, days: [],
            estimateDays: null, order: nextOrder(siblings) });
        });
        return id;
      },
      updateAssignment(id, fields) {
        m('담당 수정', (s) => Object.assign(find(s.assignments, id), fields));
      },
      deleteAssignment(id) {
        m('담당 삭제', (s) => { s.assignments = s.assignments.filter((a) => a.id !== id); });
      },

      // ---- 팀원 ----
      addMember(fields) {
        const id = newId('m');
        m('팀원 추가', (s) => {
          s.members.push({ id, name: '새 팀원', fullName: '', color: '#CCCCCC', role: '',
            vacationDays: [], order: nextOrder(s.members), ...fields });
        });
        return id;
      },
      updateMember(id, fields) {
        m('팀원 수정', (s) => Object.assign(find(s.members, id), fields));
      },
      deleteMember(id) {
        m('팀원 삭제', (s) => {
          s.members = s.members.filter((x) => x.id !== id);
          s.assignments = s.assignments.filter((a) => a.memberId !== id);
        });
      },
      moveMember(id, dir) {
        m('팀원 순서 변경', (s) => moveInList(s.members, id, dir));
      },

      // ---- 설정 ----
      updateSettings(fields) {
        m('설정 변경', (s) => Object.assign(s.settings, fields));
      },
    };
  }

  SM.createActions = createActions;
})(window.SM = window.SM || {});
