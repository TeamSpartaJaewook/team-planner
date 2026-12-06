// 구글 시트 읽기·쓰기: 관리자 본인 구글 계정 권한으로 Sheets API 호출(읽기 전용 / 저장용 권한 따로 동의)
// 결과는 파서가 쓰는 단순 격자 { rows: [[{t, bg}]], merges: [{r0, r1, c0, c1}] } (0-based, 끝 미포함)
(function (SM) {
  'use strict';

  const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
  const WRITE_SCOPE = 'https://www.googleapis.com/auth/spreadsheets'; // 시트 저장용(읽기 포함)
  const API = 'https://sheets.googleapis.com/v4/spreadsheets';
  const TOKEN_TTL = 50 * 60 * 1000; // 구글 액세스 토큰 1시간 → 여유 두고 50분

  /** 시트 URL → { id, gid } (gid 없으면 첫 탭) */
  function parseUrl(url) {
    const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(url || '');
    if (!m) return null;
    const g = /[#&?]gid=(\d+)/.exec(url);
    return { id: m[1], gid: g ? Number(g[1]) : null };
  }

  /** {red,green,blue}(0~1, 빠진 값=0) → '#RRGGBB', 흰색·없음은 null */
  function toHex(c) {
    if (!c) return null;
    const h = (v) => Math.round((v || 0) * 255).toString(16).padStart(2, '0').toUpperCase();
    const hex = `#${h(c.red)}${h(c.green)}${h(c.blue)}`;
    return hex === '#FFFFFF' ? null : hex;
  }

  /** API 응답(GridData) → 파서용 격자 */
  function toGrid(sheet) {
    const data = (sheet.data && sheet.data[0]) || {};
    const rows = (data.rowData || []).map((row) => (row.values || []).map((v) => ({
      t: (v.formattedValue || '').trim(),
      bg: toHex(v.effectiveFormat && v.effectiveFormat.backgroundColor),
    })));
    const merges = (sheet.merges || []).map((m) => ({
      r0: m.startRowIndex || 0, r1: m.endRowIndex, c0: m.startColumnIndex || 0, c1: m.endColumnIndex,
    }));
    return { rows, merges };
  }

  /**
   * @param auth firebase.auth() (Firestore 모드에서만 존재, 로컬 모드는 null)
   */
  function createSheetSource(auth) {
    const tokens = new Map(); // scope → { token, at }

    /** 권한 토큰: 없거나 만료면 구글 팝업으로 동의(읽기·쓰기 권한 따로) */
    async function getToken(scope) {
      const cached = tokens.get(scope);
      if (cached && Date.now() - cached.at < TOKEN_TTL) return cached.token;
      if (!auth || !auth.currentUser) throw new Error('로그인 상태에서만 시트를 사용할 수 있습니다');
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.addScope(scope);
      provider.setCustomParameters({ login_hint: auth.currentUser.email });
      const cred = await auth.currentUser.reauthenticateWithPopup(provider);
      tokens.set(scope, { token: cred.credential.accessToken, at: Date.now() });
      return cred.credential.accessToken;
    }

    async function call(url, scope = SCOPE, body = null) {
      const headers = { Authorization: `Bearer ${await getToken(scope)}` };
      if (body) headers['Content-Type'] = 'application/json';
      const res = await fetch(url, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
      const data = await res.json();
      if (res.ok) return data;
      if (res.status === 401) tokens.delete(scope); // 토큰 만료 → 다음 시도에 재동의
      const msg = data.error && data.error.message ? data.error.message : res.statusText;
      if (res.status === 403) throw new Error(`시트 권한이 없거나 Sheets API가 꺼져 있습니다 (${msg})`);
      if (res.status === 404) throw new Error('시트를 찾을 수 없습니다. 주소를 확인해 주세요');
      throw new Error(`시트 요청 실패 (${res.status}): ${msg}`);
    }

    async function tabs(id, scope) {
      const meta = await call(`${API}/${id}?fields=${encodeURIComponent('sheets.properties(sheetId,title)')}`, scope);
      return meta.sheets.map((x) => x.properties);
    }

    /** 시트 URL → 격자 */
    async function read(url) {
      const src = parseUrl(url);
      if (!src) throw new Error('구글 시트 주소 형식이 아닙니다');
      const list = await tabs(src.id, SCOPE);
      const tab = src.gid === null ? list[0] : list.find((p) => p.sheetId === src.gid);
      if (!tab) throw new Error(`시트에 해당 탭(gid=${src.gid})이 없습니다`);
      const fields = 'sheets(merges,data(rowData(values(formattedValue,effectiveFormat/backgroundColor))))';
      const body = await call(`${API}/${src.id}?includeGridData=true&ranges=${encodeURIComponent(`'${tab.title}'`)}&fields=${encodeURIComponent(fields)}`);
      return { title: tab.title, grid: toGrid(body.sheets[0]) };
    }

    /**
     * 격자를 같은 시트 파일의 title 탭에 통째로 쓴다(없으면 만들고, 있으면 그 탭만 비우고 다시 씀)
     * 대상이 주소의 탭(가져오기 원본)이면 거부해 원본을 보호한다
     */
    async function write(url, title, grid) {
      const src = parseUrl(url);
      if (!src) throw new Error('구글 시트 주소 형식이 아닙니다');
      const list = await tabs(src.id, WRITE_SCOPE);
      // 원본 탭은 read()와 같은 규칙으로 판별(gid 없으면 첫 탭)
      const origin = src.gid === null ? list[0] : list.find((p) => p.sheetId === src.gid);
      let tab = list.find((p) => p.title === title);
      if (tab && origin && tab.sheetId === origin.sheetId) throw new Error(`'${title}' 탭은 가져오기 원본이라 저장할 수 없습니다`);
      const batch = (requests) => call(`${API}/${src.id}:batchUpdate`, WRITE_SCOPE, { requests });
      if (!tab) {
        const res = await batch([{ addSheet: { properties: { title, gridProperties: { rowCount: grid.rows.length, columnCount: grid.width } } } }]);
        tab = res.replies[0].addSheet.properties;
      }
      await batch(SM.sheetGridRequests(tab.sheetId, grid));
      return `https://docs.google.com/spreadsheets/d/${src.id}/edit#gid=${tab.sheetId}`;
    }

    return { read, write, available: !!auth };
  }

  SM.sheetSource = { createSheetSource, parseUrl, toHex, toGrid };
})(window.SM = window.SM || {});
