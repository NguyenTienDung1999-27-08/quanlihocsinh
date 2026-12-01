import {
  loginWithGoogle,
  checkRedirectResult,
  loginWithEmail,
  registerStudentAccount,
  sendResetPassword,
  logoutUser,
  onAuthChange,
  getStaffPermission,
  getStudentByEmail,
  getPendingByEmail,
  subscribeToStudentDoc,
  subscribeTeacherCollections,
  subscribeStudentVocabGames,
  subscribeVocabConfig,
  loadPublicBootstrap,
  loadClassesList,
  loadTeacherPortalData,
  loadStudentPortalData,
  saveSettings,
  saveVocabConfig,
  updateCurrentUserProfile,
  setOrUpdatePassword,
  upsertStaffPermission,
  deleteStaffPermission,
  createLevel,
  createClass,
  deleteClass,
  addStudent,
  deleteStudent,
  addPendingStudent,
  deletePendingStudent,
  createAssignment,
  updateAssignment,
  deleteAssignment as deleteAssignmentDoc,
  deleteSubmissionsByAssignment,
  saveSubmission,
  saveAttendance,
  saveVocabGame,
  updateVocabGameStatus,
  deleteVocabGameDoc,
  updateVocabLivePlayer,
  subscribeVocabLivePlayers,
  uploadAudioToCloudinary
} from './firebase-service.js';

const replaceArr = (arr, next) => {
  if (!Array.isArray(arr)) return;
  arr.length = 0;
  if (Array.isArray(next)) arr.push(...next);
};

let unsubscribeStudentDoc = null;
let unsubscribeTeacherAll = null;
let unsubscribeStudentVocabGames = null;
let unsubscribeVocabLive = null;
let unsubscribeVocabConfig = null;
let unsubscribeTeacherVocabWatch = null;
let currentAuthUser = null;
let ATTENDANCE_DOCS = [];
window.SUBMISSIONS = window.SUBMISSIONS || [];
window.VOCAB_GAMES = window.VOCAB_GAMES || [];
window.APP_SETTINGS = window.APP_SETTINGS || { vocabMusicUrl: '' };
window.VOCAB_LIVE_PEERS = window.VOCAB_LIVE_PEERS || {};

function cleanupRealtimeListeners() {
  if (unsubscribeStudentDoc) { try { unsubscribeStudentDoc(); } catch (_) {} unsubscribeStudentDoc = null; }
  if (unsubscribeTeacherAll) { try { unsubscribeTeacherAll(); } catch (_) {} unsubscribeTeacherAll = null; }
  if (unsubscribeStudentVocabGames) { try { unsubscribeStudentVocabGames(); } catch (_) {} unsubscribeStudentVocabGames = null; }
  if (unsubscribeVocabLive) { try { unsubscribeVocabLive(); } catch (_) {} unsubscribeVocabLive = null; }
  if (unsubscribeVocabConfig) { try { unsubscribeVocabConfig(); } catch (_) {} unsubscribeVocabConfig = null; }
  if (unsubscribeTeacherVocabWatch) { try { unsubscribeTeacherVocabWatch(); } catch (_) {} unsubscribeTeacherVocabWatch = null; }
}

function stripLeadingTitleLines(lines) {
  const out = [...lines];
  while (out.length > 1) {
    const first = out[0].trim();
    const isHeader = /^(title|topic|tên bài|chủ đề|transcript|audio|listening)\s*[:\-]/i.test(first)
      || (first.length <= 60 && !/[.?!]$/.test(first) && first === first.toUpperCase() && /[A-Z]/.test(first));
    if (isHeader) out.shift();
    else break;
  }
  return out;
}

async function extractDocxText(file) {
  if (!file) return { name: '', contentText: '' };
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.txt')) {
    return { name: file.name, contentText: await file.text() };
  }
  if (lower.endsWith('.docx') && window.mammoth) {
    const buf = await file.arrayBuffer();
    const res = await window.mammoth.extractRawText({ arrayBuffer: buf });
    return { name: file.name, contentText: (res.value || '').trim() };
  }
  return { name: file.name, contentText: '' };
}

function parseShadowingLines(rawText) {
  if (!rawText || !rawText.trim()) return [];
  const splitRaw = rawText.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
  const rawLines = stripLeadingTitleLines(splitRaw);
  const sentences = [];
  rawLines.forEach(line => {
    const cleaned = line.replace(/^\d+[\.)\:]\s*/, '').trim();
    if (!cleaned) return;
    const parts = cleaned.match(/[^.?!]+[.?!]+["']?|[^.?!]+$/g) || [cleaned];
    parts.forEach(p => {
      const s = p.trim();
      if (s) sentences.push(s);
    });
  });
  return sentences.map((en, idx) => ({ id: idx + 1, en, vi: '' }));
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Không đọc được dữ liệu audio.'));
    reader.readAsDataURL(blob);
  });
}

function recomputeDerivedStats() {
  const subsByStu = {};
  window.SUBMISSIONS.forEach(sub => {
    const sid = String(sub.studentId || '');
    if (!subsByStu[sid]) subsByStu[sid] = [];
    subsByStu[sid].push(sub);
  });

  window.STUDENTS.forEach(stu => {
    if (!stu || typeof stu !== 'object') return;
    const clsAssigns = window.ASSIGNMENTS.filter(a => Array.isArray(a.classIds) && a.classIds.includes(stu.classId));
    const mySubs = subsByStu[String(stu.id)] || [];
    stu.subs = mySubs;
    const doneCount = new Set(mySubs.map(x => String(x.assignmentId))).size;
    stu.done = `${doneCount}/${clsAssigns.length}`;

    const nums = mySubs.map(x => parseFloat(String(x.score || '').split('/')[0])).filter(n => !Number.isNaN(n));
    stu.avg = nums.length ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1)) : 0;

    if (mySubs.length === 0) stu.tier = 'chualam';
    else if (stu.avg >= 8.0) stu.tier = 'gioi';
    else if (stu.avg >= 5.0) stu.tier = 'kha';
    else stu.tier = 'yeu';

    const hasFlag = mySubs.some(x => x.flag && x.flag.trim());
    stu.flagNote = hasFlag ? 'Nghi làm bừa' : '';
  });

  window.CLASSES.forEach(c => {
    const cStus = window.STUDENTS.filter(s => s.classId === c.id);
    c.students = cStus.length;
    const withSub = cStus.filter(s => (s.subs || []).length > 0);
    c.submitted = cStus.length ? Math.round((withSub.length / cStus.length) * 100) : 0;
    c.unsubmitted = cStus.length - withSub.length;
    c.flagged = cStus.filter(s => !!s.flagNote).length;
    c.avg = withSub.length ? Number((withSub.reduce((a, s) => a + s.avg, 0) / withSub.length).toFixed(1)) : 0;
  });
}

function renderRegisterClassOptions() {
  const sel = document.getElementById('regStuClass');
  if (!sel) return;
  if (window.CLASSES.length > 0) {
    sel.innerHTML = window.CLASSES.map(c => `<option value="${c.id}">Xin vào ${c.name}</option>`).join('');
  }
}

function showLoggedInShell(mode) {
  document.getElementById('authSplash')?.classList.add('hidden');
  document.getElementById('loginView')?.classList.add('hidden');
  document.getElementById('appShell')?.classList.remove('hidden');
  const badge = document.getElementById('headerUserBadge');
  if (badge) badge.textContent = window.state.userName;
  const subRole = document.getElementById('sidebarSubRole');
  const cls = window.CLASSES.find(c => c.id === (window.state.stuClassId || window.state.currentStudent?.classId));
  if (subRole) {
    if (mode === 'pending') {
      subRole.textContent = 'Tài khoản mới · Chờ xếp lớp';
    } else {
      subRole.textContent = window.state.userRole === 'student'
        ? `Học viên · ${cls ? cls.name : 'Chưa xếp lớp'}`
        : (window.state.userRole === 'admin' ? 'Quản trị viên' : 'Giáo viên phụ');
    }
  }

  const btnPrev = document.getElementById('btnPreviewStudent');
  const teacherEl = document.getElementById('teacherView');
  const studentEl = document.getElementById('studentView');
  const pendingEl = document.getElementById('pendingWaitView');
  const mobileBar = document.getElementById('mobileStudentTabBar');
  const floatContact = document.getElementById('floatingContact');

  if (mode === 'pending') {
    btnPrev?.classList.add('hidden');
    teacherEl?.classList.add('hidden');
    studentEl?.classList.add('hidden');
    mobileBar?.classList.add('hidden');
    floatContact?.classList.remove('hidden');
    pendingEl?.classList.remove('hidden');
    return;
  }

  pendingEl?.classList.add('hidden');
  if (window.state.userRole === 'student') {
    btnPrev?.classList.add('hidden');
    teacherEl?.classList.add('hidden');
    studentEl?.classList.remove('hidden');
    floatContact?.classList.remove('hidden');
    window.renderStudent();
  } else {
    studentEl?.classList.add('hidden');
    floatContact?.classList.add('hidden');
    btnPrev?.classList.remove('hidden');
    teacherEl?.classList.remove('hidden');
    window.renderTeacher();
  }
}

async function resolveUserSession(user) {
  cleanupRealtimeListeners();
  currentAuthUser = user || null;
  if (!user) {
    window.state.userRole = null;
    window.state.stuClassId = '';
    window.state.currentStudent = null;
    document.getElementById('authBootOverlay')?.classList.add('hidden');
    document.getElementById('authSplash')?.classList.add('hidden');
    document.getElementById('appShell')?.classList.add('hidden');
    document.getElementById('pendingWaitView')?.classList.add('hidden');
    document.getElementById('loginView')?.classList.remove('hidden');
    try {
      const boot = await loadPublicBootstrap();
      if (boot.classes?.length) replaceArr(window.CLASSES, boot.classes);
      renderRegisterClassOptions();
    } catch (_) {}
    return;
  }

  // Ngay khi user tồn tại -> ẩn #authBootOverlay / #loginView và hiện #appShell
  document.getElementById('authBootOverlay')?.classList.add('hidden');
  document.getElementById('authSplash')?.classList.add('hidden');
  document.getElementById('loginView')?.classList.add('hidden');
  document.getElementById('appShell')?.classList.remove('hidden');

  const email = (user.email || '').trim().toLowerCase();
  window.state.userEmail = email;

  try {
    const staff = await getStaffPermission(email);
    if (staff) {
      window.state.userRole = staff.role === 'Admin' ? 'admin' : 'coteacher';
      window.state.userName = staff.name || user.displayName || email;
      window.state.userPhone = staff.phone || '';
      const data = await loadTeacherPortalData();
      replaceArr(window.LEVELS, data.levels);
      replaceArr(window.CLASSES, data.classes);
      replaceArr(window.STAFF_PERMISSIONS, data.staff);
      replaceArr(window.PENDING_STUDENTS, data.pending);
      replaceArr(window.ASSIGNMENTS, data.assignments);
      replaceArr(window.STUDENTS, data.students);
      replaceArr(window.SUBMISSIONS, data.submissions);
      replaceArr(window.VOCAB_GAMES, data.vocabGames);
      Object.assign(window.APP_SETTINGS, { vocabMusicUrl: '' }, data.vocabConfig || {});
      ATTENDANCE_DOCS = data.attendance || [];
      if (window.LEVELS.length && !window.LEVELS.some(l => l.id === window.state.selectedLevelId)) {
        window.state.selectedLevelId = window.LEVELS[0].id;
      }
      recomputeDerivedStats();
      showLoggedInShell('teacher');

      unsubscribeVocabConfig = subscribeVocabConfig((cfg) => {
        Object.assign(window.APP_SETTINGS, { vocabMusicUrl: '' }, cfg || {});
        if (window.state.userRole !== 'student' && !window.state.previewStudent && window.state.classSection === 'vocab_race') {
          window.renderTeacher();
        }
      });

      unsubscribeTeacherAll = subscribeTeacherCollections({
        onClasses: (list) => { replaceArr(window.CLASSES, list); recomputeDerivedStats(); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onStudents: (list) => { replaceArr(window.STUDENTS, list); recomputeDerivedStats(); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onPending: (list) => { replaceArr(window.PENDING_STUDENTS, list); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onAssignments: (list) => { replaceArr(window.ASSIGNMENTS, list); recomputeDerivedStats(); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onSubmissions: (list) => { replaceArr(window.SUBMISSIONS, list); recomputeDerivedStats(); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onStaff: (list) => { replaceArr(window.STAFF_PERMISSIONS, list); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); },
        onVocabGames: (list) => { replaceArr(window.VOCAB_GAMES, list); if (window.state.userRole !== 'student' && !window.state.previewStudent) window.renderTeacher(); }
      });
      return;
    }

    const stu = await getStudentByEmail(email);
    if (stu) {
      window.state.userRole = 'student';
      window.state.userName = stu.name || user.displayName || email;
      window.state.stuClassId = stu.classId || '';
      window.state.currentStudent = stu;
      const sData = await loadStudentPortalData(stu);
      if (sData.classes?.length) replaceArr(window.CLASSES, sData.classes);
      else if (sData.cls && !window.CLASSES.some(c => c.id === sData.cls.id)) window.CLASSES.push(sData.cls);
      replaceArr(window.ASSIGNMENTS, sData.assignments);
      replaceArr(window.STUDENTS, (sData.classmates || []).filter(x => x && typeof x === 'object'));
      replaceArr(window.SUBMISSIONS, sData.submissions);
      replaceArr(window.VOCAB_GAMES, sData.vocabGames);
      Object.assign(window.APP_SETTINGS, { vocabMusicUrl: '' }, sData.vocabConfig || {});
      recomputeDerivedStats();
      const me = window.STUDENTS.find(x => String(x.id) === String(stu.id));
      if (me) window.state.currentStudent = me;

      // Khôi phục trạng thái bài Speaking Q&A đã nộp từ Firestore
      window.SUBMISSIONS.filter(sb => String(sb.studentId) === String(stu.id) && sb.type === 'speaking_qa').forEach(sb => {
        if (!window.state.speakingSubmitted) window.state.speakingSubmitted = {};
        if (!window.state.speakingGrades) window.state.speakingGrades = {};
        if (!window.state.dictQaTexts) window.state.dictQaTexts = {};
        window.state.speakingSubmitted[sb.assignmentId] = true;
        if (sb.grades) window.state.speakingGrades[sb.assignmentId] = sb.grades;
        if (sb.dictationText) window.state.dictQaTexts[sb.assignmentId] = sb.dictationText;
      });

      showLoggedInShell('student');

      unsubscribeVocabConfig = subscribeVocabConfig((cfg) => {
        Object.assign(window.APP_SETTINGS, { vocabMusicUrl: '' }, cfg || {});
      });

      if (stu.classId) {
        unsubscribeStudentVocabGames = subscribeStudentVocabGames(stu.classId, (list) => {
          replaceArr(window.VOCAB_GAMES, list);
          if ((window.state.userRole === 'student' || window.state.previewStudent) && window.state.stuPageMode !== 'vocab_race') {
            window.renderStudent();
          }
        });
      }

      unsubscribeStudentDoc = subscribeToStudentDoc(email, async (freshStu) => {
        if (!freshStu) return;
        const classChanged = freshStu.classId !== window.state.currentStudent?.classId;
        window.state.currentStudent = { ...(window.state.currentStudent || {}), ...freshStu };
        window.state.stuClassId = freshStu.classId || '';
        window.state.userName = freshStu.name || window.state.userName;
        if (classChanged) {
          const nextData = await loadStudentPortalData(freshStu);
          if (nextData.classes?.length) replaceArr(window.CLASSES, nextData.classes);
          else if (nextData.cls && !window.CLASSES.some(c => c.id === nextData.cls.id)) window.CLASSES.push(nextData.cls);
          replaceArr(window.ASSIGNMENTS, nextData.assignments);
          replaceArr(window.STUDENTS, (nextData.classmates || []).filter(x => x && typeof x === 'object'));
          replaceArr(window.SUBMISSIONS, nextData.submissions);
          replaceArr(window.VOCAB_GAMES, nextData.vocabGames);
          if (unsubscribeStudentVocabGames) { try { unsubscribeStudentVocabGames(); } catch (_) {} }
          unsubscribeStudentVocabGames = freshStu.classId
            ? subscribeStudentVocabGames(freshStu.classId, (list) => {
                replaceArr(window.VOCAB_GAMES, list);
                if ((window.state.userRole === 'student' || window.state.previewStudent) && window.state.stuPageMode !== 'vocab_race') {
                  window.renderStudent();
                }
              })
            : null;
          recomputeDerivedStats();
          window.renderStudent();
        }
      });
      return;
    }

    // Học viên mới tinh chưa có trong cả staff_permissions lẫn students -> chỉ hiện #pendingWaitView
    window.state.userRole = 'student';
    window.state.stuClassId = '';
    window.state.userName = user.displayName || email;
    window.state.currentStudent = null;
    const classesList = await loadClassesList();
    replaceArr(window.CLASSES, classesList);
    replaceArr(window.ASSIGNMENTS, []);
    replaceArr(window.STUDENTS, []);
    showLoggedInShell('pending');

    const pwEmail = document.getElementById('pendingWaitEmail');
    if (pwEmail) pwEmail.textContent = email;
    const joinSel = document.getElementById('joinClassSelect');
    if (joinSel) {
      joinSel.innerHTML = classesList.length
        ? classesList.map(c => `<option value="${c.id}">${c.name}</option>`).join('')
        : '<option value="">Chưa có lớp học</option>';
    }
    const joinNameEl = document.getElementById('joinName');
    if (joinNameEl && !joinNameEl.value.trim()) {
      joinNameEl.value = user.displayName || '';
    }

    const pending = await getPendingByEmail(email);
    if (pending) {
      const badgeEl = document.getElementById('pendingStatusBadge');
      if (badgeEl) badgeEl.textContent = 'Đang chờ Admin duyệt';
      if (joinNameEl && pending.name) joinNameEl.value = pending.name;
      const joinPhoneEl = document.getElementById('joinPhone');
      if (joinPhoneEl && pending.phone) joinPhoneEl.value = pending.phone;
      if (joinSel && pending.targetClass) joinSel.value = pending.targetClass;
      document.getElementById('joinSentNotice')?.classList.remove('hidden');
    }

    // Tự động chuyển vào lớp ngay khi Admin bấm Duyệt
    unsubscribeStudentDoc = subscribeToStudentDoc(email, async (approvedStu) => {
      if (approvedStu && approvedStu.classId) {
        await resolveUserSession(user);
      }
    });
  } catch (err) {
    console.error('resolveUserSession error:', err);
    window.showToast('Lỗi tải dữ liệu Firebase: ' + (err.message || err.code || err));
  }
}

checkRedirectResult().catch((err) => {
  console.error('getRedirectResult error:', err);
  const errEl = document.getElementById('loginError');
  if (errEl && err?.message) {
    errEl.textContent = 'Đăng nhập Google thất bại: ' + (err.message || err.code);
    errEl.classList.remove('hidden');
  }
});

document.getElementById('authBootOverlay')?.classList.remove('hidden');
document.getElementById('loginView')?.classList.add('hidden');

onAuthChange(resolveUserSession);

window.handleGoogleLogin = async function () {
  const err = document.getElementById('loginError');
  if (err) err.classList.add('hidden');
  try {
    await loginWithGoogle();
  } catch (e) {
    if (e && (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request')) {
      return;
    }
    if (err) {
      err.textContent = 'Đăng nhập Google thất bại: ' + (e.message || e.code);
      err.classList.remove('hidden');
    }
  }
};

window.handleLogin = async function () {
  const email = (document.getElementById('loginEmail')?.value || '').trim().toLowerCase();
  const pwd = document.getElementById('loginPassword')?.value || '';
  const err = document.getElementById('loginError');
  if (err) { err.textContent = ''; err.classList.add('hidden'); }
  if (!email || !pwd.trim()) {
    if (err) { err.textContent = 'Vui lòng nhập đầy đủ Gmail và mật khẩu.'; err.classList.remove('hidden'); }
    return;
  }
  try {
    await loginWithEmail(email, pwd);
  } catch (e) {
    console.error('handleLogin error:', e);
    if (err) {
      if (e && (e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password' || e.code === 'auth/user-not-found')) {
        err.textContent = 'Gmail hoặc mật khẩu chưa đúng. Nếu trước đây bạn dùng Google, hãy bấm Đăng nhập bằng Google hoặc vào Quên mật khẩu để tạo mật khẩu.';
      } else {
        const code = e?.code ? `${e.code}: ` : '';
        err.textContent = `${code}${e?.message || 'Đăng nhập thất bại.'}`;
      }
      err.classList.remove('hidden');
    }
  }
};

window.toggleStudentPreview = function () {
  window.state.previewStudent = !window.state.previewStudent;
  const btn = document.getElementById('btnPreviewStudent');
  if (btn) btn.classList.remove('hidden');
  if (window.state.previewStudent) {
    if (btn) btn.textContent = 'Quay lại Quản lý';
    document.getElementById('teacherView')?.classList.add('hidden');
    document.getElementById('studentView')?.classList.remove('hidden');
    window.state.stuPageMode = 'home';
    window.state.stuTab = 'tasks';
    window.renderStudent();
  } else {
    if (btn) btn.textContent = 'Xem giao diện Học viên';
    document.getElementById('studentView')?.classList.add('hidden');
    document.getElementById('teacherView')?.classList.remove('hidden');
    window.renderTeacher();
  }
};

window.handleForgotPassword = async function () {
  const email = (document.getElementById('loginEmail')?.value || '').trim().toLowerCase();
  const err = document.getElementById('loginError');
  if (err) err.classList.add('hidden');
  if (!email) {
    const msg = 'Vui lòng nhập Gmail của bạn vào ô trên trước rồi bấm Quên mật khẩu!';
    if (err) { err.textContent = msg; err.classList.remove('hidden'); }
    window.showToast(msg);
    return;
  }
  try {
    await sendResetPassword(email);
    window.showToast('Đã gửi link đặt lại mật khẩu tới ' + email);
  } catch (e) {
    const msg = 'Lỗi gửi email đặt lại mật khẩu: ' + (e.message || e.code);
    if (err) { err.textContent = msg; err.classList.remove('hidden'); }
    window.showToast(msg);
  }
};

window.handleStudentRegister = async function () {
  const n = document.getElementById('regStuName')?.value.trim();
  const e = document.getElementById('regStuEmail')?.value.trim().toLowerCase();
  const pw = document.getElementById('regStuPass')?.value || '';
  const pw2 = document.getElementById('regStuPass2')?.value || '';
  const clsId = document.getElementById('regStuClass')?.value || window.CLASSES[0]?.id || 'A1';
  const errBox = document.getElementById('regErrorBox');
  if (errBox) errBox.classList.add('hidden');
  if (!n || !e || !pw) {
    if (errBox) { errBox.textContent = 'Điền đủ Họ tên, Gmail và Mật khẩu!'; errBox.classList.remove('hidden'); }
    return;
  }
  if (pw.length < 6) {
    if (errBox) { errBox.textContent = 'Mật khẩu phải có ít nhất 6 ký tự!'; errBox.classList.remove('hidden'); }
    return;
  }
  if (pw !== pw2) {
    if (errBox) { errBox.textContent = 'Mật khẩu nhập lại không khớp!'; errBox.classList.remove('hidden'); }
    return;
  }
  try {
    await registerStudentAccount(e, pw, n);
    await addPendingStudent({ name: n, email: e, phone: '', targetClass: clsId });
    window.showToast('Đã tạo tài khoản cho ' + n + ' và gửi yêu cầu chờ duyệt!');
  } catch (err) {
    if (errBox) {
      errBox.textContent = 'Lỗi tạo tài khoản: ' + (err.message || err.code);
      errBox.classList.remove('hidden');
    }
  }
};

window.submitJoinClassRequest = async function () {
  const n = (document.getElementById('joinName')?.value || window.state.userName || '').trim();
  const p = (document.getElementById('joinPhone')?.value || '').trim();
  const clsId = document.getElementById('joinClassSelect')?.value || window.CLASSES[0]?.id || 'A1';
  if (!n || !p) { window.showToast('Vui lòng nhập Họ tên và SĐT/Zalo!'); return; }
  try {
    await addPendingStudent({ name: n, email: window.state.userEmail, phone: p, targetClass: clsId });
    const badgeEl = document.getElementById('pendingStatusBadge');
    if (badgeEl) badgeEl.textContent = 'Đang chờ Admin duyệt';
    document.getElementById('joinSentNotice')?.classList.remove('hidden');
    window.showToast('Đã gửi yêu cầu vào lớp!');
  } catch (err) {
    window.showToast('Lỗi gửi yêu cầu: ' + (err.message || err.code));
  }
};

window.logout = async function () {
  cleanupRealtimeListeners();
  try { await logoutUser(); } catch (_) {}
};

window.saveProfile = async function () {
  const n = (document.getElementById('profName')?.value || '').trim();
  const p = (document.getElementById('profPhone')?.value || '').trim();
  const newPass = (document.getElementById('profNewPass')?.value || '').trim();
  if (!n) { window.showToast('Tên không được để trống!'); return; }
  if (newPass && newPass.length < 6) {
    window.showToast('Mật khẩu mới phải có ít nhất 6 ký tự!');
    return;
  }
  const isStaff = window.state.userRole === 'admin' || window.state.userRole === 'coteacher';
  try {
    await updateCurrentUserProfile(n, p, isStaff, window.state.userEmail);
    if (newPass.length >= 6) {
      await setOrUpdatePassword(newPass);
    }
    window.state.userName = n;
    window.state.userPhone = p;
    if (window.state.currentStudent) {
      window.state.currentStudent.name = n;
      window.state.currentStudent.phone = p;
    }
    const badge = document.getElementById('headerUserBadge');
    if (badge) badge.textContent = n;
    window.closeModal();
    window.showToast(newPass.length >= 6 ? 'Đã cập nhật hồ sơ & mật khẩu mới!' : 'Đã cập nhật thông tin cá nhân!');
  } catch (err) {
    window.showToast('Lỗi cập nhật hồ sơ: ' + (err.message || err.code));
  }
};

window.onPushFilePick = async function (inputEl, badgeId, titleInputId) {
  const f = inputEl?.files && inputEl.files[0];
  const badge = document.getElementById(badgeId);
  if (!f) return;
  if (badge) {
    const kb = Math.max(1, Math.round(f.size / 1024));
    badge.innerHTML = `<span class="text-[#0071E3] font-semibold">✓ ${f.name}</span> <span class="text-[#86868B]">(${kb} KB)</span>`;
  }
  const tIn = titleInputId ? document.getElementById(titleInputId) : null;
  if (tIn && !tIn.value.trim()) {
    tIn.value = f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
  }
  if (inputEl.id === 'pushDictQaDocx' || inputEl.id === 'pushDictQaQsDocx') {
    try {
      const parsed = await extractDocxText(f);
      const targetId = inputEl.id === 'pushDictQaDocx' ? 'pushDictQaPaste' : 'pushDictQaQuestions';
      const targetEl = document.getElementById(targetId);
      if (targetEl && parsed.contentText) {
        targetEl.value = parsed.contentText;
        window.showToast(`Đã đọc nội dung từ ${f.name}`);
      } else if (targetEl && !parsed.contentText) {
        window.showToast(`Không trích xuất được chữ từ ${f.name}`);
      }
    } catch (err) {
      window.showToast('Lỗi đọc file Word: ' + (err.message || err));
    }
  }
};

window.submitSmartPush = async function (ids) {
  if (!ids || !ids.length) { window.showToast('Chọn ít nhất 1 lớp!'); return; }

  if (document.getElementById('pushTabVocab')?.classList.contains('active')) {
    let batch = window.state.mpVgBatch || [];
    if (batch.length === 0) {
      const raw = (document.getElementById('mpVgPaste')?.value || '').trim();
      if (raw) {
        const rows = raw.split(/\r?\n/).map(line => line.includes('\t') ? line.split('\t') : line.split('|'));
        const words = typeof window.parseVocabTableRows === 'function'
          ? window.parseVocabTableRows(rows)
          : rows.map(r => r.length >= 3 ? { en: r[0].trim(), ipa: r[1].trim(), vi: r.slice(2).join(' ').trim() } : (r.length === 2 ? { en: r[0].trim(), ipa: '', vi: r[1].trim() } : null)).filter(Boolean);
        if (words.length >= 4) batch = [{ title: 'Từ vựng mới', words, openAt: '', closeAt: '' }];
      }
    }
    if (batch.length === 0) { window.showToast('Hãy chọn file Excel hoặc dán ít nhất 4 từ vựng!'); return; }
    const direction = document.getElementById('mpVgDir')?.value || 'en_vi';
    const vgMode = document.getElementById('mpVgMode')?.value || 'live';
    const resetWrong = Number(document.getElementById('mpVgReset')?.value || 1);
    const timeLimitType = document.getElementById('mpVgTimeType')?.value || 'none';
    const timeLimitVal = Number(document.getElementById('mpVgTimeVal')?.value || 0);
    const nowTs = Date.now();
    const gamesToSave = [];
    batch.forEach((b, bIdx) => {
      ids.forEach((cid, cIdx) => {
        gamesToSave.push({
          id: 'vg_' + nowTs + '_' + bIdx + '_' + cIdx,
          classId: cid,
          title: b.title || 'Từ vựng mới',
          direction,
          mode: vgMode,
          resetWrong,
          timeLimitType,
          timeLimitVal,
          openAt: b.openAt || '',
          closeAt: b.closeAt || '',
          musicUrl: window.APP_SETTINGS.vocabMusicUrl || '',
          status: 'open',
          words: b.words || [],
          createdBy: window.state.userEmail || ''
        });
      });
    });
    try {
      window.showToast(`Đang lưu ${gamesToSave.length} phòng Đấu trường Từ vựng lên Firebase...`);
      await Promise.all(gamesToSave.map(g => saveVocabGame(g)));
      gamesToSave.forEach(g => {
        if (!window.VOCAB_GAMES.some(x => x.id === g.id)) window.VOCAB_GAMES.unshift(g);
      });
      window.state.mpVgBatch = [];
      window.closeModal();
      window.renderTeacher();
      window.showToast(`Đã giao ${gamesToSave.length} phòng Đấu trường Từ vựng!`);
    } catch (err) {
      window.showToast('Lỗi giao Đấu trường Từ vựng: ' + (err.message || err));
    }
    return;
  }

  const t = document.getElementById('pushTitle')?.value.trim() || 'Bài tập mới';
  const w = document.getElementById('pushWeek')?.value || window.WEEKS_LIST[0];
  const sess = document.getElementById('pushSession')?.value.trim() || 'Buổi 1';
  const mode = (document.getElementById('pushTabDictQa')?.classList.contains('active'))
    ? 'Nghe chép & Trả lời'
    : (document.getElementById('pushTabShadow')?.classList.contains('active') ? 'Nghe & Shadowing' : 'Trắc nghiệm');

  const isShadow = mode === 'Nghe & Shadowing';
  const isDictQa = mode === 'Nghe chép & Trả lời';
  const docxFile = document.getElementById(isShadow ? 'pushShadowDocx' : (isDictQa ? 'pushDictQaDocx' : 'pushQuizDocx'))?.files?.[0] || null;
  const audioFileObj = document.getElementById(isDictQa ? 'pushDictQaAudio' : 'pushShadowAudio')?.files?.[0] || null;

  window.showToast('Đang xử lý & lưu bài tập lên Firebase...');
  try {
    let wordFile = isShadow || isDictQa ? '' : 'De-bai.docx';
    let contentText = '';
    let questions = [];
    let lines = [];
    if (docxFile) {
      const parsed = await extractDocxText(docxFile);
      wordFile = parsed.name;
      contentText = parsed.contentText;
      if (mode === 'Trắc nghiệm' && contentText && typeof window.parseWordWorksheet === 'function') {
        questions = window.parseWordWorksheet(contentText);
      } else if (isShadow && contentText) {
        lines = parseShadowingLines(contentText);
      }
    }

    let audioUrl = '';
    if (audioFileObj) {
      window.showToast('Đang tải audio lên Cloudinary...');
      audioUrl = await uploadAudioToCloudinary(audioFileObj, audioFileObj.name);
    }

    const trTxt = isDictQa ? (document.getElementById('pushDictQaPaste')?.value || '').trim() : '';
    const spQs = isDictQa ? (document.getElementById('pushDictQaQuestions')?.value || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean) : [];
    const openAt = document.getElementById('pushOpenAt')?.value || '';
    const closeAt = document.getElementById('pushCloseAt')?.value || '';

    const newAssign = {
      id: String(Date.now()),
      week: w,
      session: sess,
      sessionName: sess,
      classIds: ids,
      type: mode,
      title: t,
      wordFile,
      contentText,
      questions,
      lines,
      audioFile: audioUrl || (audioFileObj ? audioFileObj.name : ''),
      audioDataUrl: audioUrl,
      audioUrl,
      transcriptText: trTxt,
      speakingQuestions: spQs,
      qaCount: spQs.length || 3,
      openAt,
      closeAt,
      due: closeAt && typeof window.formatScheduleShort === 'function' ? window.formatScheduleShort(closeAt) : (closeAt ? closeAt.replace('T', ' ') : 'Không giới hạn'),
      done: '0 HS',
      open: true
    };
    await createAssignment(newAssign);
    if (!window.ASSIGNMENTS.some(a => String(a.id) === newAssign.id)) {
      window.ASSIGNMENTS.unshift(newAssign);
    }
    window.state.expandedWeeks[w] = true;
    if (!window.state.expandedSessions) window.state.expandedSessions = {};
    window.state.expandedSessions[w + '::' + sess] = true;
    window.closeModal();
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast(`Đã giao bài "${t}" cho ${ids.length} lớp!`);
  } catch (err) {
    console.error('submitSmartPush error:', err);
    window.showToast('Lỗi giao bài: ' + (err.message || err.code || err));
  }
};

window.deleteAssignment = async function (assignId) {
  if (!confirm('Xóa bài tập này khỏi hệ thống?')) return;
  try {
    await deleteAssignmentDoc(String(assignId));
    try { await deleteSubmissionsByAssignment(String(assignId)); } catch (_) {}
    const idx = window.ASSIGNMENTS.findIndex(x => String(x.id) === String(assignId));
    if (idx >= 0) window.ASSIGNMENTS.splice(idx, 1);
    window.state.page = 'class';
    window.state.assignEditMode = false;
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast('Đã xóa bài tập!');
  } catch (err) {
    window.showToast('Lỗi xóa bài tập: ' + (err.message || err.code));
  }
};

window.saveAssignmentEdits = async function (assignId) {
  const a = window.ASSIGNMENTS.find(x => String(x.id) === String(assignId));
  if (!a) return;
  const title = (document.getElementById('assignEditTitle')?.value || a.title || '').trim();
  const cEl = document.getElementById('assignEditContent');
  const contentText = (cEl ? cEl.value : (a.contentText ?? '')).trim();
  const patch = { title, contentText };
  if ((a.type || '').includes('Trắc nghiệm') && cEl && typeof window.parseWordWorksheet === 'function') {
    const parsedQs = window.parseWordWorksheet(contentText);
    if (parsedQs.length > 0) patch.questions = parsedQs;
  } else if ((a.type || '').includes('Shadowing') && cEl) {
    patch.lines = parseShadowingLines(contentText);
  }
  const trEl = document.getElementById('assignEditTranscript');
  const sqEl = document.getElementById('assignEditSpeakingQs');
  if ((a.type || '') === 'Nghe chép & Trả lời' || trEl || sqEl) {
    if (trEl) patch.transcriptText = trEl.value.trim();
    if (sqEl) {
      const sqs = sqEl.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      patch.speakingQuestions = sqs;
      patch.qaCount = sqs.length || 3;
    }
  }
  if (Array.isArray(a.questions) && a.questions.length > 0 && !patch.questions) {
    const editedQs = a.questions.map(q => {
      const pEl = document.getElementById('eq-p-' + q.id);
      return pEl ? { ...q, prompt: pEl.value } : q;
    });
    patch.questions = editedQs;
  }
  try {
    await updateAssignment(String(assignId), patch);
    Object.assign(a, patch);
    window.state.assignEditMode = false;
    window.renderTeacher();
    window.showToast('Đã lưu thay đổi bài tập!');
  } catch (err) {
    window.showToast('Lỗi lưu bài tập: ' + (err.message || err.code));
  }
};

window.saveEditClass = async function (clsId) {
  const cls = window.CLASSES.find(c => c.id === clsId);
  if (!cls) return;
  const n = document.getElementById('ecName')?.value.trim();
  if (!n) { window.showToast('Tên lớp không được để trống!'); return; }
  const daysRaw = (document.getElementById('ecDays')?.value || '').split(',').map(x => x.trim()).filter(Boolean);
  const nextDays = daysRaw.length ? daysRaw : cls.days;
  const nextTime = document.getElementById('ecTime')?.value.trim() || cls.time;
  try {
    const updated = { ...cls, name: n, days: nextDays, time: nextTime };
    await createClass(updated);
    cls.name = n;
    cls.days = nextDays;
    cls.time = nextTime;
    window.closeModal();
    window.renderTeacher();
    window.showToast('Đã cập nhật lớp ' + n);
  } catch (err) {
    window.showToast('Lỗi cập nhật lớp: ' + (err.message || err.code));
  }
};

window.saveNewClass = async function () {
  const lvName = document.getElementById('ncLevel')?.value.trim() || 'LV1 · Tiếng Anh Nền tảng';
  const name = document.getElementById('ncName')?.value.trim();
  const time = document.getElementById('ncTime')?.value.trim() || '19:30';
  if (!name) { window.showToast('Vui lòng nhập tên lớp!'); return; }
  try {
    let lv = window.LEVELS.find(l => l.name.toLowerCase() === lvName.toLowerCase());
    if (!lv) {
      lv = { id: 'LV' + (window.LEVELS.length + 1), name: lvName };
      await createLevel(lv);
      window.LEVELS.push(lv);
    }
    const id = 'C' + Date.now().toString().slice(-4);
    const cls = { id, levelId: lv.id, name, days: ['T2', 'T4'], time, startDate: '2026-09-01', endDate: '2027-01-01', pinned: false };
    await createClass(cls);
    window.CLASSES.push({ ...cls, students: 0, submitted: 0, avg: 0, unsubmitted: 0, flagged: 0 });
    window.closeModal();
    window.renderTeacher();
    window.showToast('Đã tạo ' + name);
  } catch (err) {
    window.showToast('Lỗi tạo lớp: ' + (err.message || err.code));
  }
};

window.approvePending = async function (pid) {
  if (window.CLASSES.length === 0) {
    window.showToast('Chưa có lớp học nào! Vui lòng tạo lớp trước khi duyệt học viên.');
    return;
  }
  const sel = document.getElementById('sel-' + pid);
  const clsId = sel ? sel.value : '';
  const clsExists = window.CLASSES.find(c => c.id === clsId);
  if (!clsExists) { window.showToast('Lớp đã chọn không tồn tại!'); return; }
  const idx = window.PENDING_STUDENTS.findIndex(x => String(x.id) === String(pid));
  if (idx < 0) return;
  const p = window.PENDING_STUDENTS[idx];
  try {
    const stuObj = { classId: clsId, name: p.name, email: p.email, phone: p.phone || '', totalSessions: 15 };
    const newId = await addStudent(stuObj);
    await deletePendingStudent(p.email || pid);
    window.PENDING_STUDENTS.splice(idx, 1);
    window.STUDENTS.unshift({ id: newId, ...stuObj, done: '0/0', avg: 0, tier: 'chualam', present: 0, absent: 0, todayAtt: 'present', flagNote: '', subs: [] });
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast('Đã duyệt ' + p.name + ' vào ' + clsExists.name + '!');
  } catch (err) {
    window.showToast('Lỗi duyệt học viên: ' + (err.message || err.code));
  }
};

window.rejectPending = async function (pid) {
  const idx = window.PENDING_STUDENTS.findIndex(x => String(x.id) === String(pid));
  if (idx < 0) return;
  const p = window.PENDING_STUDENTS[idx];
  try {
    await deletePendingStudent(p.email || pid);
    window.PENDING_STUDENTS.splice(idx, 1);
    window.renderTeacher();
    window.showToast('Đã từ chối yêu cầu của ' + p.name);
  } catch (err) {
    window.showToast('Lỗi xóa yêu cầu: ' + (err.message || err.code));
  }
};

window.kickStudent = async function (id) {
  const idx = window.STUDENTS.findIndex(s => String(s.id) === String(id));
  if (idx < 0) return;
  const stu = window.STUDENTS[idx];
  if (!confirm(`Xóa học viên ${stu.name} khỏi lớp?`)) return;
  try {
    await deleteStudent(stu.email || stu.id);
    window.STUDENTS.splice(idx, 1);
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast('Đã xóa ' + stu.name + ' khỏi lớp.');
  } catch (err) {
    window.showToast('Lỗi xóa học viên: ' + (err.message || err.code));
  }
};

window.addManualStudent = async function () {
  const name = document.getElementById('addStuName')?.value.trim();
  const phone = document.getElementById('addStuPhone')?.value.trim() || '';
  const email = document.getElementById('addStuEmail')?.value.trim().toLowerCase();
  const classId = document.getElementById('addStuClass')?.value || window.CLASSES[0]?.id;
  if (!name || !email || !classId) { window.showToast('Vui lòng nhập đủ Họ tên, Gmail và Lớp!'); return; }
  try {
    const stuObj = { classId, name, email, phone, totalSessions: 15 };
    const newId = await addStudent(stuObj);
    window.STUDENTS.unshift({ id: newId, ...stuObj, done: '0/0', avg: 0, tier: 'chualam', present: 0, absent: 0, todayAtt: 'present', flagNote: '', subs: [] });
    recomputeDerivedStats();
    window.renderTeacher();
    window.showToast('Đã thêm học viên ' + name);
  } catch (err) {
    window.showToast('Lỗi thêm học viên: ' + (err.message || err.code));
  }
};

window.addStaffPermission = async function () {
  const email = document.getElementById('stfEmail')?.value.trim().toLowerCase();
  const name = document.getElementById('stfName')?.value.trim() || email;
  const role = document.getElementById('stfRole')?.value || 'Giáo viên phụ';
  if (!email) { window.showToast('Vui lòng nhập Gmail!'); return; }
  const allowedClasses = role === 'Admin' ? ['ALL'] : [window.CLASSES[0]?.id || 'ALL'];
  try {
    await upsertStaffPermission({ email, name, role, allowedClasses });
    const ex = window.STAFF_PERMISSIONS.find(s => s.email.toLowerCase() === email);
    if (ex) Object.assign(ex, { name, role, allowedClasses });
    else window.STAFF_PERMISSIONS.push({ email, name, role, allowedClasses });
    window.renderTeacher();
    window.showToast('Đã cấp quyền cho ' + email);
  } catch (err) {
    window.showToast('Lỗi cấp quyền: ' + (err.message || err.code));
  }
};

window.getActiveExamQuestions = function () {
  const a = window.ASSIGNMENTS.find(x => String(x.id) === String(window.state.examAssignId || window.state.assignId || window.state.currentAssignId));
  if (a) return Array.isArray(a.questions) ? a.questions : [];
  return [];
};

window.startExam = function (assignId) {
  if (assignId) {
    window.state.examAssignId = assignId;
    window.state.currentAssignId = assignId;
  } else {
    window.state.examAssignId = window.state.examAssignId || window.state.currentAssignId || window.ASSIGNMENTS[0]?.id || '';
  }
  window.state.stuPageMode = 'exam';
  window.state.examAnswers = {};
  window.state.examSubmitted = false;
  window.state.examFilter = 'all';
  window.state.examSeconds = 0;
  window.state.examSectionIdx = 0;
  clearInterval(window.state.examTimerRef);
  window.state.examTimerRef = setInterval(() => {
    window.state.examSeconds++;
    const el = document.getElementById('examTimerText');
    if (el) el.textContent = String(Math.floor(window.state.examSeconds / 60)).padStart(2, '0') + ':' + String(window.state.examSeconds % 60).padStart(2, '0');
  }, 1000);
  window.renderStudent();
};

window.submitExam = async function () {
  const assign = window.ASSIGNMENTS.find(a => String(a.id) === String(window.state.examAssignId || window.state.currentAssignId)) || window.ASSIGNMENTS[0];
  const stu = window.state.currentStudent;
  if (!confirm('Sau khi nộp bài sẽ khóa và không thể làm lại. Bạn chắc chắn muốn nộp?')) return;

  clearInterval(window.state.examTimerRef);
  window.state.examSubmitted = true;

  const activeQs = window.getActiveExamQuestions();
  let rightCount = 0;
  let blankCount = 0;
  const compactAnswers = {};
  activeQs.forEach(q => {
    const raw = (window.state.examAnswers[q.id] || '').trim();
    compactAnswers[q.id] = raw;
    if (!raw) blankCount++;
    if (q.ans && String(q.ans).trim() && raw.toLowerCase() === String(q.ans).trim().toLowerCase()) {
      rightCount++;
    }
  });

  const scoreNum = Number(((rightCount / Math.max(1, activeQs.length)) * 10).toFixed(1));
  const mins = String(Math.floor(window.state.examSeconds / 60)).padStart(2, '0');
  const secs = String(window.state.examSeconds % 60).padStart(2, '0');

  if (stu && assign) {
    try {
      const subId = `${stu.id}_${assign.id}`;
      const subDoc = {
        id: subId,
        studentId: stu.id,
        studentName: stu.name,
        classId: stu.classId,
        assignmentId: assign.id,
        title: assign.title,
        type: 'exam',
        score: `${scoreNum}/10`,
        duration: `${mins}:${secs}`,
        flag: window.state.examSeconds < 20 ? `Nộp trong ${window.state.examSeconds} giây` : '',
        answers: compactAnswers,
        locked: true,
        attemptsCount: 1
      };
      await saveSubmission(subDoc);
      const exIdx = window.SUBMISSIONS.findIndex(x => String(x.id) === subId);
      if (exIdx >= 0) window.SUBMISSIONS[exIdx] = subDoc;
      else window.SUBMISSIONS.unshift(subDoc);
      recomputeDerivedStats();
    } catch (err) {
      console.error('submitExam save error:', err);
      window.showToast('Đã chấm điểm nhưng lỗi lưu Firestore: ' + (err.message || err.code));
    }
  }

  window.renderStudent();
  window.showToast(`Đã nộp bài: ${scoreNum}/10 điểm!`);
};

window.submitShadowingWork = async function () {
  const activeShadowAssign = window.ASSIGNMENTS.find(x => String(x.id) === String(window.state.shadowAssignId)) || window.ASSIGNMENTS.find(x => (x.type || '').includes('Shadowing')) || null;
  const activeLines = activeShadowAssign
    ? (Array.isArray(activeShadowAssign.lines) ? activeShadowAssign.lines : [])
    : (window.SHADOWING_LINES || []);
  let totalPct = 0;
  let counted = 0;
  const lineDetails = activeLines.map(ln => {
    const dText = window.state.dictationInputs[ln.id] || '';
    const dRes = dText.trim() ? window.compareWords(ln.en, dText) : null;
    const sText = window.state.speechInputs[ln.id] || '';
    const sRes = window.state.speechResults[ln.id] || (sText.trim() ? window.compareWords(ln.en, sText) : null);
    const bestPct = Math.max(dRes ? dRes.pct : 0, sRes ? sRes.pct : 0);
    if (dRes || sRes) { totalPct += bestPct; counted++; }
    return {
      id: ln.id, en: ln.en,
      dictText: dText, dictPct: dRes ? dRes.pct : 0, dictMissed: dRes ? dRes.missed : [],
      speechText: sText, speechPct: sRes ? sRes.pct : 0, speechMissed: sRes ? sRes.missed : []
    };
  });
  const finalScore = counted ? ((totalPct / activeLines.length) / 10).toFixed(1) : '0.0';

  const stu = window.state.currentStudent;
  if (stu && activeShadowAssign) {
    try {
      const subId = `${stu.id}_${activeShadowAssign.id}`;
      const subDoc = {
        id: subId,
        studentId: stu.id,
        studentName: stu.name,
        classId: stu.classId,
        assignmentId: activeShadowAssign.id,
        title: activeShadowAssign.title,
        type: 'shadow',
        score: `${finalScore}/10`,
        lineDetails,
        locked: true
      };
      await saveSubmission(subDoc);
      const exIdx = window.SUBMISSIONS.findIndex(x => String(x.id) === subId);
      if (exIdx >= 0) window.SUBMISSIONS[exIdx] = subDoc;
      else window.SUBMISSIONS.unshift(subDoc);
      recomputeDerivedStats();
    } catch (err) {
      console.error('submitShadowingWork save error:', err);
    }
  }
  window.showToast('Đã nộp bài Shadowing: ' + finalScore + '/10 điểm!');
};

window.submitSpeakingQA = async function (assignId, qLen) {
  const recs = (window.state.speakingRecords && window.state.speakingRecords[assignId]) || {};
  const count = Object.keys(recs).length;
  if (count === 0) { window.showToast('Bạn chưa ghi âm câu nào!'); return; }

  const dqAssign = window.ASSIGNMENTS.find(x => String(x.id) === String(assignId)) || {};
  const spQs = Array.from({ length: qLen }, (_, i) => (dqAssign.speakingQuestions && dqAssign.speakingQuestions[i]) || ('Câu hỏi ' + (i + 1) + ' trong Audio'));
  const transcriptContext = dqAssign.transcriptText || '';
  const dictVal = (window.state.dictQaTexts && window.state.dictQaTexts[assignId]) || '';

  if (!window.state.speakingSubmitted) window.state.speakingSubmitted = {};
  if (!window.state.speakingGrades) window.state.speakingGrades = {};
  window.state.speakingGrades[assignId] = {};
  window.state.speakingGrading = 'Đang chấm bài (khoảng 5–10 giây)...';
  window.renderStudent();

  try {
    const results = await Promise.all(
      Array.from({ length: qLen }, async (_, i) => {
        const rec = recs[i];
        if (!rec || !rec.blob) {
          return {
            idx: i,
            grade: {
              score: '0.0',
              transcript: '(Chưa ghi âm)',
              feedback: 'Chưa có câu trả lời cho câu hỏi này.'
            }
          };
        }
        const audioBase64 = await blobToBase64(rec.blob);
        const resp = await fetch('/api/grade-speaking', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: rec.blob.type || 'audio/webm',
            question: spQs[i],
            transcriptContext
          })
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data?.error || ('HTTP ' + resp.status));
        }
        const sc = Number(data.score);
        const safeScore = Number.isFinite(sc) ? Math.min(10, Math.max(0, sc)).toFixed(1) : '0.0';
        return {
          idx: i,
          grade: {
            score: safeScore,
            transcript: data.transcript || '(Không có nội dung)',
            feedback: data.feedback || ''
          }
        };
      })
    );

    let sumScore = 0;
    results.forEach(({ idx, grade }) => {
      window.state.speakingGrades[assignId][idx] = grade;
      sumScore += parseFloat(grade.score);
    });

    const avgScore = (sumScore / Math.max(1, qLen)).toFixed(1);
    window.state.speakingSubmitted[assignId] = true;

    const stu = window.state.currentStudent;
    if (stu) {
      const subId = `${stu.id}_${assignId}`;
      const subDoc = {
        id: subId,
        studentId: stu.id,
        studentName: stu.name,
        classId: stu.classId,
        assignmentId: assignId,
        title: dqAssign.title || 'Nghe chép & Trả lời',
        type: 'speaking_qa',
        score: `${avgScore}/10`,
        dictationText: dictVal,
        grades: window.state.speakingGrades[assignId],
        locked: true
      };
      await saveSubmission(subDoc);
      const exIdx = window.SUBMISSIONS.findIndex(x => String(x.id) === subId);
      if (exIdx >= 0) window.SUBMISSIONS[exIdx] = subDoc;
      else window.SUBMISSIONS.unshift(subDoc);
      recomputeDerivedStats();
    }

    window.state.speakingGrading = '';
    window.renderStudent();
    window.showToast(`Đã chấm xong (${avgScore}/10) và khóa bài thành công!`);
  } catch (err) {
    console.error('submitSpeakingQA error:', err);
    window.state.speakingGrading = '';
    window.renderStudent();
    window.showToast('Lỗi chấm điểm Speaking: ' + (err.message || err));
  }
};

function attachVocabMusicUploader() {
  const urlInput = document.getElementById('vgMusicUrl');
  if (!urlInput || document.getElementById('vgMusicUploadWrap')) return;
  const wrap = document.createElement('div');
  wrap.id = 'vgMusicUploadWrap';
  wrap.className = 'flex flex-col sm:flex-row gap-2 items-stretch sm:items-center';
  urlInput.parentNode.insertBefore(wrap, urlInput);
  wrap.appendChild(urlInput);
  urlInput.classList.add('flex-1');

  const lbl = document.createElement('label');
  lbl.className = 'cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#F5F5F7] hover:bg-[#E5E5EA] text-xs font-semibold text-[#1D1D1F] transition select-none';
  lbl.innerHTML = `<input id="vgMusicFile" type="file" accept="audio/*" class="hidden" /><span id="vgMusicFileName">🎵 Chọn MP3 tải lên</span>`;
  wrap.appendChild(lbl);

  const fileInput = lbl.querySelector('#vgMusicFile');
  const nameSpan = lbl.querySelector('#vgMusicFileName');
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files && fileInput.files[0];
    if (!f) return;
    nameSpan.textContent = 'Đang tải...';
    try {
      window.showToast('Đang tải nhạc nền MP3 lên Cloudinary...');
      const uploadedUrl = await uploadAudioToCloudinary(f, f.name);
      urlInput.value = uploadedUrl;
      nameSpan.textContent = '✓ ' + f.name;
      window.showToast('Đã tải nhạc nền MP3!');
    } catch (err) {
      nameSpan.textContent = '🎵 Chọn MP3 tải lên';
      window.showToast('Lỗi tải MP3: ' + (err.message || err));
    }
  });
}

if (typeof window.renderTeacher === 'function') {
  const _origRenderTeacher = window.renderTeacher;
  window.renderTeacher = function (...args) {
    const res = _origRenderTeacher.apply(this, args);
    attachVocabMusicUploader();
    return res;
  };
}

window.createVocabGame = async function (clsId) {
  const title = (document.getElementById('vgTitle')?.value || '').trim() || 'Đấu trường Từ vựng';
  const dir = document.getElementById('vgDir')?.value || 'en_vi';
  const mode = document.getElementById('vgMode')?.value || 'live';
  const resetWrong = parseInt(document.getElementById('vgReset')?.value || '1', 10);
  let musicUrl = (document.getElementById('vgMusicUrl')?.value || '').trim();
  const musicFile = document.getElementById('vgMusicFile')?.files?.[0];
  const raw = document.getElementById('vgWords')?.value || '';
  const words = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const p = l.split('|').map(x => x.trim());
    if (p.length >= 3) return { en: p[0], ipa: p[1], vi: p.slice(2).join(' ') };
    if (p.length === 2) return { en: p[0], ipa: '', vi: p[1] };
    const eq = l.split(/\s*[=:\-–]\s*/);
    return eq.length >= 2 ? { en: eq[0].trim(), ipa: '', vi: eq.slice(1).join(' - ').trim() } : null;
  }).filter(Boolean);
  if (words.length < 4) { window.showToast('Cần ít nhất 4 từ vựng!'); return; }

  try {
    if (musicFile && !musicUrl.startsWith('http')) {
      window.showToast('Đang tải nhạc nền MP3 lên Cloudinary...');
      musicUrl = await uploadAudioToCloudinary(musicFile, musicFile.name);
    }
    const gameDoc = {
      id: 'vg_' + Date.now(),
      classId: clsId,
      title,
      direction: dir,
      mode,
      resetWrong,
      musicUrl,
      words,
      status: 'open',
      createdBy: window.state.userEmail || ''
    };
    await saveVocabGame(gameDoc);
    if (!window.VOCAB_GAMES.some(x => x.id === gameDoc.id)) {
      window.VOCAB_GAMES.unshift(gameDoc);
    }
    window.renderTeacher();
    window.showToast('Đã tạo & lưu phòng thi từ vựng!');
  } catch (err) {
    window.showToast('Lỗi tạo phòng thi: ' + (err.message || err));
  }
};

window.toggleVocabGameStatus = async function (vgId) {
  const g = window.VOCAB_GAMES.find(x => x.id === vgId);
  if (!g) return;
  const nextStatus = g.status === 'open' ? 'closed' : 'open';
  try {
    await updateVocabGameStatus(vgId, nextStatus);
    g.status = nextStatus;
    window.renderTeacher();
  } catch (err) {
    window.showToast('Lỗi cập nhật trạng thái: ' + (err.message || err));
  }
};

window.deleteVocabGame = async function (vgId) {
  try {
    await deleteVocabGameDoc(vgId);
    const idx = window.VOCAB_GAMES.findIndex(x => x.id === vgId);
    if (idx >= 0) window.VOCAB_GAMES.splice(idx, 1);
    window.renderTeacher();
    window.showToast('Đã xóa phòng thi từ vựng!');
  } catch (err) {
    window.showToast('Lỗi xóa phòng thi: ' + (err.message || err));
  }
};

const VR_PEER_AVATARS = ['🦊', '🐼', '🦁', '🐨', '🐸', '🐯', '🦄', '🐙', '🐧', '🦉'];
function getMyVocabUid() {
  const raw = currentAuthUser?.uid || window.state.currentStudent?.id || window.state.userEmail || 'guest';
  return String(raw).replace(/[^a-zA-Z0-9_-]/g, '_');
}
function pickAvatarForUid(uid) {
  let h = 0;
  for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
  return VR_PEER_AVATARS[h % VR_PEER_AVATARS.length];
}

const _origStartVocabRace = window.startVocabRace;
window.startVocabRace = function (vgId) {
  if (unsubscribeVocabLive) { try { unsubscribeVocabLive(); } catch (_) {} unsubscribeVocabLive = null; }
  if (typeof _origStartVocabRace === 'function') _origStartVocabRace(vgId);

  const vg = window.VOCAB_GAMES.find(x => x.id === vgId);
  const vr = window.state.vocabRace;
  if (!vg || !vr || vg.mode !== 'live') return;

  const myUid = getMyVocabUid();
  const myAv = pickAvatarForUid(myUid);
  updateVocabLivePlayer(vg.id, myUid, {
    uid: myUid,
    name: window.state.userName || 'Học viên',
    av: myAv,
    progress: 0,
    done: false
  }).catch(() => {});

  unsubscribeVocabLive = subscribeVocabLivePlayers(vg.id, (players) => {
    const curVr = window.state.vocabRace;
    if (!curVr || curVr.gameId !== vg.id) return;
    curVr.peers = players
      .filter(p => String(p.id) !== myUid && String(p.uid || '') !== myUid)
      .map(p => ({
        id: p.id,
        name: p.name || 'Bạn học',
        av: p.av || '🦊',
        progress: Number(p.progress) || 0,
        done: !!p.done
      }));
    if (window.state.stuPageMode === 'vocab_race') {
      window.renderStudent();
    }
  });
};

const _origPickVocabOption = window.pickVocabOption;
window.pickVocabOption = function (idx) {
  if (typeof _origPickVocabOption === 'function') _origPickVocabOption(idx);
  const vr = window.state.vocabRace;
  if (!vr) return;
  const vg = window.VOCAB_GAMES.find(x => x.id === vr.gameId);
  if (!vg || vg.mode !== 'live') return;

  const myUid = getMyVocabUid();
  const myAv = pickAvatarForUid(myUid);
  const pushProgress = () => {
    const curVr = window.state.vocabRace;
    if (!curVr || curVr.gameId !== vg.id) return;
    updateVocabLivePlayer(vg.id, myUid, {
      uid: myUid,
      name: window.state.userName || 'Học viên',
      av: myAv,
      progress: Number(curVr.progress) || 0,
      done: !!curVr.done
    }).catch(() => {});
  };
  pushProgress();
  setTimeout(pushProgress, 620);
};

const _origOpenGlobalMusicModal = window.openGlobalMusicModal;
window.openGlobalMusicModal = function () {
  if (typeof _origOpenGlobalMusicModal === 'function') _origOpenGlobalMusicModal();
  const fileEl = document.getElementById('globalMusicFile');
  const urlEl = document.getElementById('globalMusicUrl');
  if (fileEl && !fileEl.dataset.boundCloud) {
    fileEl.dataset.boundCloud = '1';
    fileEl.addEventListener('change', async () => {
      const f = fileEl.files && fileEl.files[0];
      if (!f) return;
      try {
        window.showToast('Đang tải nhạc nền MP3 lên Cloudinary...');
        const uploadedUrl = await uploadAudioToCloudinary(f, f.name);
        if (urlEl) urlEl.value = uploadedUrl;
        window.showToast('Đã tải nhạc nền MP3! Bấm "Lưu nhạc chung" để áp dụng.');
      } catch (err) {
        window.showToast('Lỗi tải MP3: ' + (err.message || err));
      }
    });
  }
};

window.saveGlobalVocabMusic = async function () {
  try {
    const fileEl = document.getElementById('globalMusicFile');
    const urlEl = document.getElementById('globalMusicUrl');
    let u = (urlEl?.value || '').trim();
    const f = fileEl?.files?.[0];
    if (f && (!u || !u.startsWith('http'))) {
      window.showToast('Đang tải nhạc nền MP3 lên Cloudinary...');
      u = await uploadAudioToCloudinary(f, f.name);
      if (urlEl) urlEl.value = u;
    }
    await saveVocabConfig({ vocabMusicUrl: u });
    window.APP_SETTINGS.vocabMusicUrl = u;
    window.closeModal();
    window.renderTeacher();
    window.showToast('Đã lưu nhạc nền chung lên hệ thống!');
  } catch (err) {
    window.showToast('Lỗi lưu nhạc nền chung: ' + (err.message || err));
  }
};

window.saveBatchVocabGames = async function () {
  const batch = window.state.vgBatchPreview || [];
  if (batch.length === 0) { window.showToast('Chưa có bộ từ nào!'); return; }
  const clsIds = Array.from(document.querySelectorAll('.vg-cls-cb:checked')).map(x => x.value);
  if (clsIds.length === 0) { window.showToast('Chọn ít nhất 1 lớp!'); return; }
  const direction = document.getElementById('vgDir')?.value || 'en_vi';
  const mode = document.getElementById('vgMode')?.value || 'live';
  const resetWrong = Number(document.getElementById('vgReset')?.value || 1);
  const timeLimitType = document.getElementById('vgTimeType')?.value || 'none';
  const timeLimitVal = Number(document.getElementById('vgTimeVal')?.value || 0);

  const nowTs = Date.now();
  const gamesToSave = [];
  batch.forEach((b, bIdx) => {
    clsIds.forEach((cid, cIdx) => {
      gamesToSave.push({
        id: 'vg_' + nowTs + '_' + bIdx + '_' + cIdx,
        classId: cid,
        title: b.title || 'Bộ từ mới',
        direction,
        mode,
        resetWrong,
        timeLimitType,
        timeLimitVal,
        openAt: b.openAt || '',
        closeAt: b.closeAt || '',
        musicUrl: window.APP_SETTINGS.vocabMusicUrl || '',
        status: 'open',
        words: b.words || [],
        createdBy: window.state.userEmail || ''
      });
    });
  });

  try {
    window.showToast(`Đang lưu ${gamesToSave.length} phòng thi lên Firebase...`);
    await Promise.all(gamesToSave.map(g => saveVocabGame(g)));
    gamesToSave.forEach(g => {
      if (!window.VOCAB_GAMES.some(x => x.id === g.id)) {
        window.VOCAB_GAMES.unshift(g);
      }
    });
    window.state.vgBatchPreview = [];
    window.renderTeacher();
    window.showToast(`Đã tạo & lên lịch ${gamesToSave.length} phòng thi cho ${clsIds.length} lớp!`);
  } catch (err) {
    window.showToast('Lỗi tạo phòng hàng loạt: ' + (err.message || err));
  }
};

const _origOpenTeacherVocabWatch = window.openTeacherVocabWatch;
window.openTeacherVocabWatch = function (vgId) {
  if (unsubscribeTeacherVocabWatch) {
    try { unsubscribeTeacherVocabWatch(); } catch (_) {}
    unsubscribeTeacherVocabWatch = null;
  }
  if (typeof _origOpenTeacherVocabWatch === 'function') {
    _origOpenTeacherVocabWatch(vgId);
  } else {
    window.state.watchVocabGameId = vgId;
    window.state.watchMusicOn = false;
    window.renderTeacher();
  }
  unsubscribeTeacherVocabWatch = subscribeVocabLivePlayers(vgId, (players) => {
    window.VOCAB_LIVE_PEERS[vgId] = players;
    if (window.state.watchVocabGameId === vgId) {
      window.renderTeacher();
    }
  });
};

const _origCloseTeacherVocabWatch = window.closeTeacherVocabWatch;
window.closeTeacherVocabWatch = function () {
  if (unsubscribeTeacherVocabWatch) {
    try { unsubscribeTeacherVocabWatch(); } catch (_) {}
    unsubscribeTeacherVocabWatch = null;
  }
  if (typeof _origCloseTeacherVocabWatch === 'function') {
    _origCloseTeacherVocabWatch();
  } else {
    window.state.watchVocabGameId = null;
    window.state.watchMusicOn = false;
    window.renderTeacher();
  }
};
