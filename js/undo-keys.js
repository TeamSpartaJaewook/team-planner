// 되돌리기/다시 실행: 툴바 버튼 + ⌘Z / ⇧⌘Z (입력 중·편집 창 열림 상태에서는 무시)
(function (SM) {
  'use strict';

  /** @param store undo()/redo()가 작업 이름(없으면 null)을 돌려주는 저장소 */
  function bindUndo(store, toast) {
    const undo = () => { const l = store.undo(); toast(l ? `되돌림: ${l}` : '되돌릴 작업 없음'); };
    const redo = () => { const l = store.redo(); toast(l ? `다시 실행: ${l}` : '다시 실행할 작업 없음'); };
    document.getElementById('btn-undo').addEventListener('click', undo);
    document.getElementById('btn-redo').addEventListener('click', redo);
    window.addEventListener('keydown', (e) => {
      if (document.getElementById('dlg').open || e.target.matches('input, textarea, select')) return;
      if (document.body.classList.contains('tab-tc')) return; // TC 탭에서는 일정 되돌리기 안 함(보이지 않는 변경 방지)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      }
    });
  }

  SM.bindUndo = bindUndo;
})(window.SM = window.SM || {});
