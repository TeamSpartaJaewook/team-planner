// 앱 본체: 저장소·권한·액션·편집 창 연결, 툴바/필터 상태, 렌더 루프 (시작은 boot.js)
(function (SM) {
  'use strict';

  const UI_KEY = 'sm_schedule_ui_v1';
  const LEFT_WIDTH = 380; // 고정 왼쪽 열 폭 합계(css와 일치)
  const esc = (s) => SM.renderUtil.esc(s);

  /** 화면 상태(데이터 아님): 보기 모드·필터·확대 — 브라우저별로만 저장 */
  function loadUi() {
    const def = { tab: 'schedule', view: 'project', dayWidth: 26, members: [], search: '', hidePast: false, skipOff: true, tcStatus: 'all' };
    const raw = localStorage.getItem(UI_KEY);
    if (!raw) return def;
    try {
      return { ...def, ...JSON.parse(raw) };
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      return def;
    }
  }

  /**
   * @param {{store, access, user, signOut?}} env store=LocalStore|FirestoreStore, access=권한(관리자 판정)
   * @returns app (toast 등 외부에서 쓰는 기능)
   */
  function startApp(env) {
    const { store, access } = env;
    const ui = loadUi();
    const $ = (sel) => document.querySelector(sel);
    const scrollEl = $('#grid-wrap');
    let idx = SM.model.buildIndex(store.getState());
    let ctxCache = null;
    let toastTimer = 0;
    let renderPending = false;

    const app = {
      store,
      access,
      isAdmin: () => access.isAdmin(),
      actions: SM.createActions(store),
      getState: () => store.getState(),
      getIdx: () => idx,
      myMemberId: () => myMemberId(),
      toast(msg) {
        const el = $('#toast');
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
      },
    };
    let tcView = null;
    const dlgE = SM.createEntityDialogs(app);
    const dlgS = SM.createSettingsDialogs(app);

    function saveUi() {
      localStorage.setItem(UI_KEY, JSON.stringify(ui));
    }

    function buildCtx() {
      const s = store.getState();
      const today = SM.date.today();
      return { state: s, idx, today, view: ui.view, dayWidth: ui.dayWidth, skipOff: ui.skipOff, admin: access.isAdmin(), me: myMemberId(),
        // 로드맵 보기는 담당자 구분이 없으므로 팀원 필터를 적용하지 않는다
        dates: SM.date.range(s.settings.rangeStart, s.settings.rangeEnd),
        filter: SM.makeFilter(idx, ui.view === 'roadmap' ? { ...ui, members: [] } : ui, today) };
    }

    /** 로그인 메일과 연결된 팀원 id(없으면 null) */
    function myMemberId() {
      if (!access.email) return null;
      const m = idx.members.find((x) => (x.email || '').toLowerCase() === access.email);
      return m ? m.id : null;
    }

    function renderToolbar() {
      // 권한별 버튼 노출: body.role-member 이면 .admin-only 숨김(실제 차단은 보안 규칙)
      document.body.classList.toggle('role-admin', access.isAdmin());
      document.body.classList.toggle('role-member', !access.isAdmin());
      const role = access.mode === 'local' ? '로컬 저장' : `실시간 공유 · ${access.isAdmin() ? '관리자' : '편집자'}`;
      $('#store-badge').textContent = role;
      const me = myMemberId();
      $('#user-email').textContent = access.email ? `${access.email}${me ? ` (${idx.memberById.get(me).name})` : ''}` : '';
      $('#user-email').classList.toggle('warn', !!access.email && !me && !access.isAdmin());
      $('#btn-logout').hidden = !env.signOut;
      document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === ui.view));
      document.body.classList.toggle('view-roadmap', ui.view === 'roadmap');
      document.body.classList.toggle('tab-tc', ui.tab === 'tc');
      document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
      const sel = new Set(ui.members);
      $('#member-filter').innerHTML = `<button class="fchip${sel.size === 0 ? ' active' : ''}" data-fm="">전체</button>`
        + idx.members.map((m) => `<button class="fchip${sel.has(m.id) ? ' active' : ''}" data-fm="${m.id}" style="--mc:${m.color}">${esc(m.name)}</button>`).join('');
      $('#work-types').innerHTML = store.getState().settings.workTypes.map((w) => `<li>${esc(w.name)} <b>${esc(w.duration)}</b></li>`).join('');
      $('#hide-past').checked = ui.hidePast;
      $('#skip-off').checked = ui.skipOff;
      $('#zoom').value = ui.dayWidth;
      $('#search').value = ui.search;
    }

    function render() {
      if (tcView) tcView.render();
      ctxCache = buildCtx();
      document.documentElement.style.setProperty('--dw', `${ui.dayWidth}px`);
      scrollEl.innerHTML = SM.renderGrid(ctxCache);
      pinFrozenRows();
      renderToolbar();
    }

    /** 상단 고정 행(팀원 현황 등): 렌더된 위치를 재서 sticky top 지정 */
    function pinFrozenRows() {
      scrollEl.querySelectorAll('tr.frz').forEach((tr) => {
        const top = `${tr.offsetTop}px`;
        tr.querySelectorAll('td').forEach((td) => { td.style.top = top; });
      });
    }

    function scrollToToday() {
      const th = scrollEl.querySelector('th.today');
      if (th) scrollEl.scrollLeft = Math.max(0, th.offsetLeft - LEFT_WIDTH - ui.dayWidth * 3);
      else app.toast('오늘이 표시 기간 밖입니다 (설정에서 기간 변경)');
    }

    // ---- 데이터 변경 → 다시 그리기 (드래그 중이면 끝난 뒤로 미룸: 행이 교체되면 드래그가 끊김) ----
    function refresh() {
      if (document.body.classList.contains('dragging')) { renderPending = true; return; }
      idx = SM.model.buildIndex(store.getState());
      render();
    }
    store.subscribe(refresh);
    access.onChange(refresh);
    window.addEventListener('mouseup', () => {
      if (!renderPending) return;
      renderPending = false;
      requestAnimationFrame(refresh);
    });

    // ---- 드래그 칠하기 ----
    SM.attachDrag(scrollEl, {
      getCtx: () => ctxCache,
      onAssign: (id, dates, add) => app.actions.setAssignmentDays(id, dates, add),
      onVacation: (memberId, dates, add) => app.actions.setVacationDays(memberId, dates, add),
      onMarkerRange: (projectId, start, end) => dlgE.markerRange(projectId, start, end),
      onMarkerClick: (projectId, markerId) => dlgE.editMarker(projectId, markerId),
      onMoveAssign: (id, from, to) => app.actions.moveAssignmentDays(id, from, to),
      onMoveMarker: (projectId, markerId, start, end) => app.actions.updateMarker(projectId, markerId, { start, end }),
      onLocked: () => app.toast(myMemberId() ? '본인 일정만 수정할 수 있습니다' : '내 계정과 연결된 팀원이 없습니다 — 관리자에게 팀원 메일 등록을 요청하세요'),
    });

    // ---- 표 안 버튼(이름 클릭 등) ----
    const ACTS = {
      'edit-project': (b) => dlgE.editProject(b.dataset.project),
      'add-task': (b) => dlgE.addTask(b.dataset.project),
      'edit-task': (b) => dlgE.editTask(b.dataset.task),
      'add-assign': (b) => dlgE.addAssignee(b.dataset.task),
      'edit-assign': (b) => dlgE.editAssignment(b.dataset.assignment),
      'edit-member': (b) => dlgS.editMember(b.dataset.member),
    };
    scrollEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (!access.isAdmin()) { app.toast('관리자만 수정할 수 있습니다'); return; }
      ACTS[b.dataset.act](b);
    });

    // ---- 탭: 스케줄 / TC ----
    tcView = SM.createTcView(app, env.tcStore, ui, saveUi);
    document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      const toSchedule = b.dataset.tab === 'schedule' && ui.tab !== 'schedule';
      ui.tab = b.dataset.tab; saveUi(); render();
      if (toSchedule) scrollToToday();
    }));

    // ---- 툴바 ----
    document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
      ui.view = b.dataset.view; saveUi(); render();
    }));
    $('#member-filter').addEventListener('click', (e) => {
      const b = e.target.closest('[data-fm]');
      if (!b) return;
      const id = b.dataset.fm;
      if (!id) ui.members = [];
      else ui.members = ui.members.includes(id) ? ui.members.filter((x) => x !== id) : [...ui.members, id];
      saveUi(); render();
    });
    $('#search').addEventListener('input', (e) => { ui.search = e.target.value; saveUi(); render(); });
    $('#hide-past').addEventListener('change', (e) => { ui.hidePast = e.target.checked; saveUi(); render(); });
    $('#skip-off').addEventListener('change', (e) => { ui.skipOff = e.target.checked; saveUi(); render(); });
    $('#zoom').addEventListener('input', (e) => {
      const center = (scrollEl.scrollLeft + scrollEl.clientWidth / 2 - LEFT_WIDTH) / ui.dayWidth;
      ui.dayWidth = Number(e.target.value); saveUi(); render();
      scrollEl.scrollLeft = center * ui.dayWidth + LEFT_WIDTH - scrollEl.clientWidth / 2;
    });
    $('#btn-today').addEventListener('click', scrollToToday);
    $('#btn-add-project').addEventListener('click', () => dlgE.newProject());
    $('#btn-members').addEventListener('click', () => SM.createMemberListDialog(app, dlgS).open());
    $('#btn-settings').addEventListener('click', () => dlgS.editSettings());
    $('#btn-data').addEventListener('click', () => dlgS.dataMenu());
    $('#btn-logout').addEventListener('click', () => env.signOut());
    $('#btn-admins').addEventListener('click', () => dlgS.editAdmins());
    // 시트 ▾ 메뉴: 항목 클릭 또는 바깥 클릭 시 닫기
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sheet]');
      if (!e.target.closest('#sheet-menu') || b) $('#sheet-menu').open = false;
      if (b) (b.dataset.sheet === 'import' ? env.sync : env.exporter).open();
    });
    document.body.classList.toggle('mode-local', access.mode === 'local');
    SM.bindUndo(store, app.toast);

    render();
    scrollToToday();
    if (access.mode !== 'local' && !access.isAdmin() && !myMemberId()) {
      app.toast('내 계정과 연결된 팀원이 없어 보기만 가능합니다 (관리자에게 메일 등록 요청)');
    }
    return app;
  }

  SM.startApp = startApp;
})(window.SM = window.SM || {});
