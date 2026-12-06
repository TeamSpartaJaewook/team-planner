// 시트로 완전 덮어쓰기: 변경분 병합이 아니라 시트 내용 그대로 프로젝트·업무·담당·팀원을 교체
//   - 같은 이름 팀원은 id·로그인 메일·역할·순서를 유지(본인 권한 연결이 끊기지 않게), 색은 시트에 있으면 시트 색
//   - 시트에 없는 팀원은 삭제. 설정(공휴일·반복 일정·목표 작업시간)은 유지하고 표시 기간만 시트 머리글 범위로
(function (SM) {
  'use strict';

  const esc = (s) => SM.renderUtil.esc(s);

  /** 비교용 개수 */
  function counts(s) {
    return {
      members: s.members.length,
      projects: s.projects.length,
      tasks: s.tasks.length,
      assignments: s.assignments.length,
      days: s.assignments.reduce((n, a) => n + a.days.length, 0),
      markers: s.projects.reduce((n, p) => n + (p.markers || []).length, 0),
    };
  }

  /**
   * @param state 웹 현재 상태
   * @param next 이번 파싱 결과(SM.parseSheet)
   * @param defaults 설정이 없을 때 쓸 기본값
   * @returns { state, before, after, removedMembers, kept }
   */
  function overwriteSheet(state, next, defaults) {
    const blank = { members: [], projects: [], tasks: [], assignments: [] };
    if (state.settings) blank.settings = SM.store.clone(state.settings);
    const s = SM.mergeSheet(blank, null, next, defaults).state;
    if (next.dateMin && next.dateMax) Object.assign(s.settings, { rangeStart: next.dateMin, rangeEnd: next.dateMax });

    // 같은 이름 팀원 정보 이어받기(담당의 memberId도 기존 id로)
    const old = new Map((state.members || []).map((m) => [m.name, m]));
    const sheetColor = new Map(next.members.map((m) => [m.name, m.color]));
    const remap = new Map();
    let kept = 0;
    s.members.forEach((m) => {
      const o = old.get(m.name);
      if (!o) return;
      remap.set(m.id, o.id);
      Object.assign(m, { id: o.id, email: o.email || '', role: o.role || '', order: o.order, color: sheetColor.get(m.name) || o.color });
      kept += 1;
    });
    s.assignments.forEach((a) => { if (remap.has(a.memberId)) a.memberId = remap.get(a.memberId); });
    s.members.sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9)).forEach((m, i) => { m.order = i; });

    const names = new Set(s.members.map((m) => m.name));
    const removedMembers = (state.members || []).filter((m) => !names.has(m.name)).map((m) => m.name);
    const cur = { members: [], projects: [], tasks: [], assignments: [], ...state };
    return { state: s, before: counts(cur), after: counts(s), removedMembers, kept };
  }

  const ROWS = [['팀원', 'members'], ['프로젝트', 'projects'], ['업무', 'tasks'], ['담당', 'assignments'], ['일정 칸', 'days'], ['IN·서비스 기간', 'markers']];

  /** 덮어쓰기 미리보기(현재 → 시트) */
  function overwritePreviewHtml(title, r, parsed) {
    const table = ROWS.map(([k, f]) => `<tr><th>${k}</th><td>${r.before[f]} → <b>${r.after[f]}</b></td></tr>`).join('');
    const removed = r.removedMembers.length ? `<p class="msg" style="color:var(--danger)">시트에 없어 삭제되는 팀원: <b>${esc(r.removedMembers.join(', '))}</b></p>` : '';
    return `<p class="msg">탭 <b>${esc(title)}</b> · <b>완전 덮어쓰기</b>: 웹의 프로젝트·업무·담당·방학을 지우고 시트 내용으로 교체합니다.<br>`
      + `<span class="muted">같은 이름 팀원 ${r.kept}명의 로그인 메일·역할은 유지 · 공휴일·반복 일정·목표 작업시간 설정 유지 · ⌘Z로 되돌리기 가능</span></p>`
      + `<table class="sync-table">${table}</table>${removed}`
      + (parsed.unmatched.length ? `<details class="sync-list"><summary>시트에서 해석 못 한 칸 ${parsed.unmatched.length}건</summary><ul>${parsed.unmatched.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : '')
      + '<div class="inline-btns"><button type="button" class="btn danger" data-apply>시트로 완전 덮어쓰기</button></div>';
  }

  SM.overwriteSheet = overwriteSheet;
  SM.overwritePreviewHtml = overwritePreviewHtml;
})(window.SM = window.SM || {});
