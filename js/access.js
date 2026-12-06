// 권한: 관리자 목록(meta/admins.emails) 구독 → 관리자 / 편집자 판정
// 실제 차단은 Firestore 보안 규칙이 한다. 여기서는 화면(버튼 노출)만 맞춘다.
(function (SM) {
  'use strict';

  const ADMINS_PATH = 'meta/admins';
  const ALLOW_PATH = 'meta/allowlist'; // 회사 도메인 외 로그인 허용 메일
  const norm = (list) => [...new Set(list.map((e) => e.trim().toLowerCase()).filter(Boolean))];

  /** Firestore 기반 권한 */
  class Access {
    constructor(db, email) {
      this._ref = db.doc(ADMINS_PATH);
      this._allowRef = db.doc(ALLOW_PATH);
      this._email = email.toLowerCase();
      this._emails = [];
      this._allow = [];
      this._allowSub = null;
      this._listeners = new Set();
      this._ready = new Promise((resolve, reject) => {
        let first = true;
        this._ref.onSnapshot((snap) => {
          this._emails = snap.exists ? (snap.data().emails || []).map((e) => e.toLowerCase()) : [];
          this._watchAllowlist();
          if (first) { first = false; resolve(); return; }
          this._listeners.forEach((fn) => fn());
        }, reject);
      });
    }

    /** 허용 메일 목록은 관리자만 읽을 수 있어 관리자가 된 뒤에만 구독 */
    _watchAllowlist() {
      if (this._allowSub || !this.isAdmin()) return;
      this._allowSub = this._allowRef.onSnapshot((snap) => {
        this._allow = snap.exists ? (snap.data().emails || []).map((e) => e.toLowerCase()) : [];
      }, (err) => console.error('[허용 메일]', err));
    }

    ready() { return this._ready; }
    get email() { return this._email; }
    get mode() { return 'firestore'; }
    isAdmin() { return this._emails.includes(this._email); }
    hasAnyAdmin() { return this._emails.length > 0; }
    admins() { return [...this._emails]; }
    allowlist() { return [...this._allow]; }
    /** 회사 메일이거나 허용 메일이면 true */
    isAllowedEmail(email) {
      const e = email.toLowerCase();
      return e.endsWith(`@${window.SM_ALLOWED_DOMAIN}`) || this._allow.includes(e);
    }
    onChange(fn) { this._listeners.add(fn); }

    /** 관리자가 한 명도 없을 때만: 내 계정을 첫 관리자로(보안 규칙이 이 경우만 허용) */
    claimFirstAdmin() {
      return this._ref.set({ emails: [this._email] });
    }

    /** 관리자 목록 저장(관리자만 가능). 본인 제외는 화면에서 막는다 */
    setAdmins(emails) {
      return this._ref.set({ emails: norm(emails) });
    }

    /** 회사 외 허용 메일 저장(관리자만) */
    setAllowlist(emails) {
      return this._allowRef.set({ emails: norm(emails) });
    }
  }

  /** 로컬 저장 모드: 혼자 쓰므로 항상 관리자 */
  class LocalAccess {
    ready() { return Promise.resolve(); }
    get email() { return ''; }
    get mode() { return 'local'; }
    isAdmin() { return true; }
    hasAnyAdmin() { return true; }
    admins() { return []; }
    allowlist() { return []; }
    isAllowedEmail() { return true; }
    onChange() {}
  }

  SM.Access = Access;
  SM.LocalAccess = LocalAccess;
})(window.SM = window.SM || {});
