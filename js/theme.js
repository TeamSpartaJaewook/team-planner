// UI 컬러 테마: <html data-theme>만 바꾸고 색은 css/themes.css 변수가 담당
// <head>에서 로드해 저장된 테마를 첫 화면 그리기 전에 적용(깜빡임 방지)
(function (SM) {
  'use strict';

  const KEY = 'sm_theme';
  const THEMES = [
    { id: 'light', name: '라이트' },
    { id: 'dark', name: '다크' },
    { id: 'midnight', name: '미드나잇' },
    { id: 'nord', name: '노르드' },
    { id: 'forest', name: '포레스트' },
    { id: 'sepia', name: '세피아' },
  ];

  /** 저장값 → 없으면 OS 다크 모드 설정 따라감 */
  function saved() {
    const v = localStorage.getItem(KEY);
    if (THEMES.some((t) => t.id === v)) return v;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function apply(id) {
    document.documentElement.dataset.theme = id;
    localStorage.setItem(KEY, id);
  }

  /** 툴바 선택 상자 연결 */
  function bind(select) {
    select.innerHTML = THEMES.map((t) => `<option value="${t.id}">${t.name}</option>`).join('');
    select.value = document.documentElement.dataset.theme;
    select.addEventListener('change', () => apply(select.value));
  }

  document.documentElement.dataset.theme = saved();
  document.addEventListener('DOMContentLoaded', () => bind(document.getElementById('theme')));

  SM.theme = { THEMES, apply };
})(window.SM = window.SM || {});
