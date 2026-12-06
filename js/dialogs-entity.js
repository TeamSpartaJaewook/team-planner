// 편집 창: 프로젝트 · 마커(IN/서비스 기간) · 업무 · 담당
(function (SM) {
  'use strict';

  const D = SM.dialog;
  const esc = (s) => SM.renderUtil.esc(s);
  const LIVE_COLORS = ['#F9CB9C', '#DD7E6B', '#E06666', '#EAD1DC', '#B6D7A8', '#9FC5E8'];

  /** 담당자 체크박스 목록 */
  function memberChecks(idx, checkedIds, daysByMember = new Map()) {
    return `<div class="checks">${idx.members.map((m) => {
      const n = daysByMember.get(m.id);
      const hint = n ? `<em>${n}일</em>` : '';
      return `<label class="check"><input type="checkbox" name="mem" value="${m.id}"${checkedIds.has(m.id) ? ' checked' : ''}>${SM.renderUtil.memberChip(m)}${hint}</label>`;
    }).join('')}</div>`;
  }

  function checkedMembers(root) {
    return [...root.querySelectorAll('input[name="mem"]:checked')].map((el) => el.value);
  }

  function createEntityDialogs(app) {
    const A = app.actions;

    function projectForm(p) {
      return D.field('이름', D.input('name', p.name))
        + `<div class="row2">${D.field('구분', D.input('category', p.category, 'text', 'placeholder="서비스 / 서비스/출시"'))}`
        + `${D.field('색', D.input('color', p.color, 'color'))}</div>`
        + D.field('메모', `<textarea name="memo" rows="3">${esc(p.memo)}</textarea>`);
    }

    function readProject(root) {
      return { name: D.val(root, 'name') || '이름 없음', category: D.val(root, 'category'),
        color: D.val(root, 'color'), memo: root.querySelector('[name="memo"]').value.trim() };
    }

    function editProject(projectId) {
      const p = app.getIdx().projectById.get(projectId);
      const markers = [...p.markers].sort((a, b) => a.start.localeCompare(b.start))
        .map((mk) => `<li><button type="button" class="link" data-mk="${mk.id}">${mk.type === 'in' ? '🔴 IN' : '▬ ' + esc(mk.label || '서비스 기간')} · ${SM.date.label(mk.start)}${mk.end && mk.end !== mk.start ? ' ~ ' + SM.date.label(mk.end) : ''}</button></li>`).join('');
      D.open({
        title: '프로젝트 편집',
        body: projectForm(p)
          + `<div class="field"><span>IN · 서비스 기간</span><ul class="mk-list">${markers || '<li class="muted">없음 — 서비스 행을 클릭/드래그해서 추가</li>'}</ul></div>`
          + '<div class="inline-btns"><button type="button" class="btn" data-move="-1">▲ 위로</button><button type="button" class="btn" data-move="1">▼ 아래로</button></div>',
        onMount(root) {
          root.querySelectorAll('[data-mk]').forEach((b) => b.addEventListener('click', () => editMarker(projectId, b.dataset.mk)));
          root.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => A.moveProject(projectId, Number(b.dataset.move))));
        },
        buttons: [
          { label: '삭제', kind: 'danger left', onClick: () => { D.confirm('프로젝트 삭제', `"${p.name}"과 그 안의 업무·일정을 모두 삭제할까요? (⌘Z로 되돌릴 수 있음)`, '삭제', () => A.deleteProject(projectId)); return false; } },
          { label: '취소' },
          { label: '저장', kind: 'primary', onClick: (root) => A.updateProject(projectId, readProject(root)) },
        ],
      });
    }

    function newProject() {
      D.open({
        title: '새 프로젝트',
        body: projectForm({ name: '', category: '서비스', color: '#D9EAD3', memo: '' }),
        buttons: [{ label: '취소' }, { label: '추가', kind: 'primary', onClick: (root) => A.addProject(readProject(root)) }],
      });
    }

    function markerForm(mk, idx, projectId) {
      const tasks = (idx.tasksByProject.get(projectId) || []).map((t) => ({ value: t.id, label: t.name }));
      const colors = LIVE_COLORS.map((c) => `<option value="${c}"${c === mk.color ? ' selected' : ''} style="background:${c}">${c}</option>`).join('');
      return D.field('종류', D.select('type', [{ value: 'in', label: 'IN (적용일)' }, { value: 'live', label: '서비스 기간(막대)' }], mk.type))
        + `<div class="row2">${D.field('시작', D.input('start', mk.start, 'date'))}${D.field('끝', D.input('end', mk.end || mk.start, 'date'))}</div>`
        + D.field('라벨', D.input('label', mk.type === 'in' ? '' : mk.label, 'text', 'placeholder="예: [정령스킨9] 대지정령"'))
        + `<div class="row2">${D.field('막대 색', `<select name="color">${colors}</select>`)}`
        + `${D.field('관련 업무(선택)', D.select('taskId', [{ value: '', label: '— 프로젝트 전체 —' }, ...tasks], mk.taskId || ''))}</div>`;
    }

    function readMarker(root) {
      const type = D.val(root, 'type');
      const start = D.val(root, 'start');
      let end = D.val(root, 'end') || start;
      if (end < start) end = start;
      const mk = { type, start, end: type === 'in' ? start : end, label: type === 'in' ? 'IN' : D.val(root, 'label'), color: D.val(root, 'color') };
      const taskId = D.val(root, 'taskId');
      if (taskId) mk.taskId = taskId;
      return mk;
    }

    /** 서비스 행 드래그 결과 → 새 마커 */
    function markerRange(projectId, start, end) {
      const mk = { type: start === end ? 'in' : 'live', start, end, label: '', color: LIVE_COLORS[0] };
      D.open({
        title: start === end ? 'IN 추가' : '서비스 기간 추가',
        body: markerForm(mk, app.getIdx(), projectId),
        buttons: [{ label: '취소' }, { label: '추가', kind: 'primary', onClick: (root) => A.addMarker(projectId, readMarker(root)) }],
      });
    }

    function editMarker(projectId, markerId) {
      const mk = app.getIdx().projectById.get(projectId).markers.find((x) => x.id === markerId);
      D.open({
        title: mk.type === 'in' ? 'IN 편집' : '서비스 기간 편집',
        body: markerForm(mk, app.getIdx(), projectId),
        buttons: [
          { label: '삭제', kind: 'danger left', onClick: () => A.removeMarker(projectId, markerId) },
          { label: '취소' },
          { label: '저장', kind: 'primary', onClick: (root) => { const next = readMarker(root); if (!next.taskId) next.taskId = undefined; A.updateMarker(projectId, markerId, next); } },
        ],
      });
    }

    function addTask(projectId) {
      const idx = app.getIdx();
      D.open({
        title: `업무 추가 — ${idx.projectById.get(projectId).name}`,
        body: D.field('업무 이름', D.input('name', '', 'text', 'placeholder="예: UI, 지휘관 스킨, 개발"'))
          + `<div class="field"><span>담당자 (여러 명 가능)</span>${memberChecks(idx, new Set())}</div>`,
        buttons: [{ label: '취소' }, { label: '추가', kind: 'primary', onClick: (root) => A.addTask(projectId, D.val(root, 'name') || '작업', checkedMembers(root)) }],
      });
    }

    function editTask(taskId) {
      const idx = app.getIdx();
      const t = idx.taskById.get(taskId);
      const list = idx.assignmentsByTask.get(taskId) || [];
      const daysBy = new Map(list.map((a) => [a.memberId, a.days.length]));
      D.open({
        title: '업무 편집',
        body: D.field('업무 이름', D.input('name', t.name))
          + `<div class="field"><span>담당자 (체크 해제 시 그 사람의 일정도 삭제)</span>${memberChecks(idx, new Set(daysBy.keys()), daysBy)}</div>`
          + '<div class="inline-btns"><button type="button" class="btn" data-move="-1">▲ 위로</button><button type="button" class="btn" data-move="1">▼ 아래로</button></div>',
        onMount(root) {
          root.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => A.moveTask(taskId, Number(b.dataset.move))));
        },
        buttons: [
          { label: '삭제', kind: 'danger left', onClick: () => { D.confirm('업무 삭제', `"${t.name}"과 담당 일정을 삭제할까요? (⌘Z로 되돌릴 수 있음)`, '삭제', () => A.deleteTask(taskId)); return false; } },
          { label: '취소' },
          { label: '저장', kind: 'primary', onClick: (root) => A.updateTask(taskId, D.val(root, 'name') || t.name, checkedMembers(root)) },
        ],
      });
    }

    /** 업무 행의 ＋ → 담당자 한 명 추가 */
    function addAssignee(taskId) {
      const idx = app.getIdx();
      const have = new Set((idx.assignmentsByTask.get(taskId) || []).map((a) => a.memberId));
      const options = D.memberOptions(idx).filter((o) => !have.has(o.value));
      if (!options.length) { app.toast('모든 팀원이 이미 담당입니다'); return; }
      D.open({
        title: `담당자 추가 — ${idx.taskById.get(taskId).name}`,
        body: D.field('팀원', D.select('memberId', options, options[0].value)),
        buttons: [{ label: '취소' }, { label: '추가', kind: 'primary', onClick: (root) => A.addAssignment(taskId, D.val(root, 'memberId')) }],
      });
    }

    function editAssignment(assignmentId) {
      const idx = app.getIdx();
      const a = app.getState().assignments.find((x) => x.id === assignmentId);
      const span = a.days.length ? `${SM.date.label(a.days[0])} ~ ${SM.date.label(a.days[a.days.length - 1])} · ${a.days.length}일` : '등록된 일정 없음';
      D.open({
        title: SM.model.assignmentTitle(a, idx),
        body: `<div class="row2">${D.field('담당자', D.select('memberId', D.memberOptions(idx), a.memberId))}`
          + `${D.field('예상 작업일', D.input('estimateDays', a.estimateDays ?? '', 'number', 'min="0" step="0.5"'))}</div>`
          + `<p class="muted">${esc(span)}</p>`
          + '<div class="inline-btns"><button type="button" class="btn" data-clear>일정 모두 지우기</button></div>',
        onMount(root) {
          root.querySelector('[data-clear]').addEventListener('click', () => {
            A.setAssignmentDays(assignmentId, a.days, false);
            document.getElementById('dlg').close();
          });
        },
        buttons: [
          { label: '담당 삭제', kind: 'danger left', onClick: () => A.deleteAssignment(assignmentId) },
          { label: '취소' },
          { label: '저장', kind: 'primary', onClick: (root) => {
            const est = D.val(root, 'estimateDays');
            const memberId = D.val(root, 'memberId');
            const dup = memberId !== a.memberId && app.getState().assignments.some((x) => x.taskId === a.taskId && x.memberId === memberId);
            if (dup) { app.toast('그 팀원은 이미 이 업무의 담당자입니다'); return false; }
            A.updateAssignment(assignmentId, { memberId, estimateDays: est === '' ? null : Number(est) });
          } },
        ],
      });
    }

    return { editProject, newProject, markerRange, editMarker, addTask, editTask, addAssignee, editAssignment };
  }

  SM.createEntityDialogs = createEntityDialogs;
})(window.SM = window.SM || {});
