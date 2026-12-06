// 팀원 편집 창(관리자): 팀원 목록에서 추가 · 편집 · 삭제 · 순서 변경을 한 곳에서
(function (SM) {
  'use strict';

  const D = SM.dialog;
  const esc = (s) => SM.renderUtil.esc(s);

  /**
   * @param app startApp의 app(actions, getState)
   * @param dlgS createSettingsDialogs 결과(editMember, confirmDeleteMember)
   */
  function createMemberListDialog(app, dlgS) {
    const A = app.actions;

    /** 팀원 한 줄: 색 · 이름 · 부가 정보 · 담당 수 · ▲▼ · 편집 · 삭제 */
    function rowsHtml() {
      const st = app.getState();
      const members = [...st.members].sort((a, b) => (a.order || 0) - (b.order || 0));
      if (!members.length) return '<p class="muted">팀원이 없습니다. 아래 ＋ 팀원 추가로 등록하세요.</p>';
      return members.map((m, i) => {
        const count = st.assignments.filter((a) => a.memberId === m.id).length;
        const info = [m.fullName !== m.name ? m.fullName : '', m.role, m.email || '메일 미연결'].filter(Boolean).join(' · ');
        return `<div class="mrow"><span class="dot" style="background:${esc(m.color)}"></span>`
          + `<b>${esc(m.name)}</b><span class="muted mrow-info">${esc(info)}</span><span class="muted">담당 ${count}</span>`
          + `<button type="button" class="btn icon" data-act="up" data-id="${m.id}" ${i === 0 ? 'disabled' : ''} title="위로">▲</button>`
          + `<button type="button" class="btn icon" data-act="down" data-id="${m.id}" ${i === members.length - 1 ? 'disabled' : ''} title="아래로">▼</button>`
          + `<button type="button" class="btn" data-act="edit" data-id="${m.id}">편집</button>`
          + `<button type="button" class="btn danger" data-act="del" data-id="${m.id}">삭제</button></div>`;
      }).join('');
    }

    function open() {
      D.open({
        title: '팀원 편집',
        wide: true,
        body: '<p class="muted">순서는 팀원 현황·사람별 보기 순서입니다. 삭제하면 그 팀원의 담당 일정도 함께 지워집니다(⌘Z로 되돌리기).</p><div class="mlist"></div>',
        onMount(root) {
          const list = root.querySelector('.mlist');
          list.innerHTML = rowsHtml();
          list.addEventListener('click', (e) => {
            const b = e.target.closest('[data-act]');
            if (!b) return;
            const id = b.dataset.id;
            if (b.dataset.act === 'edit') dlgS.editMember(id, open);
            else if (b.dataset.act === 'del') dlgS.confirmDeleteMember(id, open);
            else { A.moveMember(id, b.dataset.act === 'up' ? -1 : 1); list.innerHTML = rowsHtml(); }
          });
        },
        buttons: [
          { label: '닫기' },
          { label: '＋ 팀원 추가', kind: 'primary', onClick: () => { dlgS.editMember(null, open); return false; } },
        ],
      });
    }

    return { open };
  }

  SM.createMemberListDialog = createMemberListDialog;
})(window.SM = window.SM || {});
