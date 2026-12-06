// 저장소 계층: UI는 이 인터페이스(ready/getState/subscribe/mutate/undo/redo/replaceAll)만 사용한다.
// 구현 2종: LocalStore(이 파일, localStorage) · FirestoreStore(firestore-store.js, 실시간 공유)
//
// Firestore 매핑
//   members/{id}, projects/{id}, tasks/{id}, assignments/{id}  ← COLLECTIONS 배열의 각 원소 = 문서 1개
//   meta/settings                                              ← state.settings
(function (SM) {
  'use strict';

  const COLLECTIONS = ['members', 'projects', 'tasks', 'assignments'];
  const UNDO_LIMIT = 50;

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /** 새 문서 id (Firestore 자동 id와 비슷한 20자) */
  function newId(prefix) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let s = '';
    for (let i = 0; i < 12; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return `${prefix}_${s}`;
  }

  /**
   * 두 상태의 문서 단위 차이.
   * 반환: [{ collection, id, doc }]  (doc === null 이면 삭제)
   */
  function diffState(prev, next) {
    const changes = [];
    COLLECTIONS.forEach((col) => {
      const before = new Map(prev[col].map((d) => [d.id, d]));
      const after = new Map(next[col].map((d) => [d.id, d]));
      after.forEach((doc, id) => {
        const old = before.get(id);
        if (!old || JSON.stringify(old) !== JSON.stringify(doc)) changes.push({ collection: col, id, doc });
      });
      before.forEach((_, id) => {
        if (!after.has(id)) changes.push({ collection: col, id, doc: null });
      });
    });
    if (JSON.stringify(prev.settings) !== JSON.stringify(next.settings)) {
      changes.push({ collection: 'meta', id: 'settings', doc: next.settings });
    }
    return changes;
  }

  /** 필수 구조·참조 확인: 깨진 데이터는 저장 전에 오류로 막는다(가져오기로 앱이 망가지지 않게) */
  function validate(state) {
    COLLECTIONS.forEach((col) => {
      if (!Array.isArray(state[col])) throw new TypeError(`state.${col} 배열이 없습니다`);
    });
    const st = state.settings;
    if (!st || !st.rangeStart || !st.rangeEnd) throw new TypeError('settings 기간이 없습니다');
    ['holidays', 'rotations', 'workTypes'].forEach((k) => {
      if (!Array.isArray(st[k])) throw new TypeError(`settings.${k} 배열이 없습니다`);
    });
    const ids = (col) => new Set(state[col].map((d) => d.id));
    const members = ids('members');
    const projects = ids('projects');
    const tasks = ids('tasks');
    state.projects.forEach((p) => {
      if (!Array.isArray(p.markers)) throw new TypeError(`프로젝트 ${p.id}의 markers가 없습니다`);
    });
    state.tasks.forEach((t) => {
      if (!projects.has(t.projectId)) throw new TypeError(`업무 ${t.id}의 프로젝트 ${t.projectId}가 없습니다`);
    });
    state.assignments.forEach((a) => {
      if (!members.has(a.memberId) || !tasks.has(a.taskId) || !Array.isArray(a.days)) {
        throw new TypeError(`담당 ${a.id}의 참조(팀원/업무/days)가 올바르지 않습니다`);
      }
    });
    return state;
  }

  /** localStorage 기반 저장소 */
  class LocalStore {
    constructor(storageKey, seed) {
      this._key = storageKey;
      this._seed = seed;
      this._listeners = new Set();
      this._undo = [];
      this._redo = [];
      this._state = this._loadOrSeed();
    }

    _loadOrSeed() {
      const raw = localStorage.getItem(this._key);
      if (!raw) return validate(clone(this._seed));
      try {
        return validate(JSON.parse(raw));
      } catch (err) {
        if (!(err instanceof SyntaxError || err instanceof TypeError)) throw err;
        console.error('[일정툴] 저장 데이터 손상 → 초기 데이터로 시작', err);
        localStorage.setItem(`${this._key}_broken_${Date.now()}`, raw);
        return validate(clone(this._seed));
      }
    }

    /** 데이터 준비 완료(로컬은 즉시) */
    ready() {
      return Promise.resolve();
    }

    isEmpty() {
      return false;
    }

    getState() {
      return this._state;
    }

    subscribe(listener) {
      this._listeners.add(listener);
      return () => this._listeners.delete(listener);
    }

    /** recipe(draft)로 상태를 수정해 저장. 변경이 없으면 아무 일도 하지 않음 */
    mutate(label, recipe) {
      const draft = clone(this._state);
      recipe(draft);
      validate(draft);
      const changes = diffState(this._state, draft);
      if (changes.length === 0) return changes;
      this._undo.push({ label, state: this._state });
      if (this._undo.length > UNDO_LIMIT) this._undo.shift();
      this._redo = [];
      this._commit(draft, changes);
      return changes;
    }

    undo() {
      const entry = this._undo.pop();
      if (!entry) return null;
      this._redo.push({ label: entry.label, state: this._state });
      this._commit(entry.state, diffState(this._state, entry.state));
      return entry.label;
    }

    redo() {
      const entry = this._redo.pop();
      if (!entry) return null;
      this._undo.push({ label: entry.label, state: this._state });
      this._commit(entry.state, diffState(this._state, entry.state));
      return entry.label;
    }

    /** 전체 교체(가져오기/초기화). FirestoreStore와 맞춰 Promise 반환 */
    replaceAll(label, state) {
      this.mutate(label, (draft) => {
        Object.keys(draft).forEach((k) => delete draft[k]);
        Object.assign(draft, clone(validate(state)));
      });
      return Promise.resolve();
    }

    resetToSeed() {
      this.replaceAll('초기 데이터로 되돌리기', this._seed);
    }

    _commit(next, changes) {
      this._state = next;
      localStorage.setItem(this._key, JSON.stringify(next));
      this._listeners.forEach((fn) => fn(next, changes));
    }
  }

  SM.store = { LocalStore, diffState, validate, newId, clone, COLLECTIONS, UNDO_LIMIT };
})(window.SM = window.SM || {});
