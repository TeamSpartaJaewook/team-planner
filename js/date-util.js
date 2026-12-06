// 날짜 유틸: 모든 날짜는 'YYYY-MM-DD' 문자열(UTC 기준 계산, 타임존 영향 없음)
(function (SM) {
  'use strict';

  const DAY_MS = 86400000;
  const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  /** 문자열 → UTC 자정 Date */
  function parse(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }

  /** Date → 문자열 */
  function format(dt) {
    return dt.toISOString().slice(0, 10);
  }

  function addDays(iso, n) {
    return format(new Date(parse(iso).getTime() + n * DAY_MS));
  }

  function diffDays(a, b) {
    return Math.round((parse(b) - parse(a)) / DAY_MS);
  }

  /** 시작~끝(포함) 날짜 배열 */
  function range(start, end) {
    const out = [];
    const n = diffDays(start, end);
    for (let i = 0; i <= n; i++) out.push(addDays(start, i));
    return out;
  }

  /** 로컬 기준 오늘 */
  function today() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function weekday(iso) {
    return parse(iso).getUTCDay();
  }

  function isWeekend(iso) {
    const w = weekday(iso);
    return w === 0 || w === 6;
  }

  /** 'M/D(요일)' 표기 */
  function label(iso) {
    const dt = parse(iso);
    return `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}(${WEEKDAYS[dt.getUTCDay()]})`;
  }

  SM.date = { parse, format, addDays, diffDays, range, today, weekday, isWeekend, label, WEEKDAYS };
})(window.SM = window.SM || {});
