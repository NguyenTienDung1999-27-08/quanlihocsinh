import {
  loginWithGoogle,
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
  loadPublicBootstrap,
  loadClassesList,
  loadTeacherPortalData,
  loadStudentPortalData,
  saveSettings,
  updateCurrentUserProfile,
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
  uploadAudioToCloudinary
} from './firebase-service.js';

const replaceArr = (arr, next) => {
  if (!Array.isArray(arr)) return;
  arr.length = 0;
  if (Array.isArray(next)) arr.push(...next);
};

let unsubscribeStudentDoc = null;
let unsubscribeTeacherAll = null;
let currentAuthUser = null;
let ATTENDANCE_DOCS = [];

function cleanupRealtimeListeners() {
  if (unsubscribeStudentDoc) { try { unsubscribeStudentDoc(); } catch (_) {} unsubscribeStudentDoc = null; }
  if (unsubscribeTeacherAll) { try { unsubscribeTeacherAll(); } catch (_) {} unsubscribeTeacherAll = null; }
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
  SUBMISSIONS.forEach(sub => {
    const sid = String(sub.studentId || '');
    if (!subsByStu[sid]) subsByStu[sid] = [];
    subsByStu[sid].push(sub);
  });

  STUDENTS.forEach(stu => {
    const clsAssigns = ASSIGNMENTS.filter(a => Array.isArray(a.classIds) && a.classIds.includes(stu.classId));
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

  CLASSES.forEach(c => {
    const cStus = STUDENTS.filter(s => s.classId === c.id);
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
  if (CLASSES.length > 0) {
    sel.innerHTML = CLASSES.map(c => `<option value="${c.id}">Xin vào ${c.name}</option>`).join('');
  }
}

function showLoggedInShell() {
  document.getElementById('authSplash')?.classList.add('hidden');
  document.getElementById('loginView')?.classList.add('hidden');
  document.getElementById('appShell')?.classList.remove('hidden');
  const badge = document.getElementById('headerUserBadge');
  if (badge) badge.textContent = state.userName;
  const subRole = document.getElementById('sidebarSubRole');
  const cls = CLASSES.find(c => c.id === state.currentStudent?.classId);
  if (subRole) {
    subRole.textContent = state.userRole === 'student'
      ? `Học viên · ${cls ? cls.name : 'Chưa xếp lớp'}`
      : (state.userRole === 'admin' ? 'Quản trị viên' : 'Giáo viên phụ');
  }

  const btnPrev = document.getElementById('btnPreviewStudent');
  if (state.userRole === 'student') {
    btnPrev?.classList.add('hidden');
    document.getElementById('teacherView')?.classList.add('hidden');
    document.getElementById('studentView')?.classList.remove('hidden');
    document.getElementById('floatingContact')?.classList.remove('hidden');
    renderStudent();
  } else {
    document.getElementById('studentView')?.classList.add('hidden');
    document.getElementById('floatingContact')?.classList.add('hidden');
    btnPrev?.classList.remove('hidden');
    document.getElementById('teacherView')?.classList.remove('hidden');
    renderTeacher();
  }
}

async function resolveUserSession(user) {
  cleanupRealtimeListeners();
  currentAuthUser = user || null;
  if (!user) {
    state.userRole = null;
    state.currentStudent = null;
    document.getElementById('authSplash')?.classList.add('hidden');
    document.getElementById('appShell')?.classList.add('hidden');
    document.getElementById('loginView')?.classList.remove('hidden');
    try {
      const boot = await loadPublicBootstrap();
      if (boot.classes?.length) replaceArr(CLASSES, boot.classes);
      renderRegisterClassOptions();
    } catch (_) {}
    return;
  }

  const email = (user.email || '').trim().toLowerCase();
  state.userEmail = email;

  try {
    const staff = await getStaffPermission(email);
    if (staff) {
      state.userRole = staff.role === 'Admin' ? 'admin' : 'coteacher';
      state.userName = staff.name || user.displayName || email;
      state.userPhone = staff.phone || '';
      const data = await loadTeacherPortalData();
      replaceArr(LEVELS, data.levels);
      replaceArr(CLASSES, data.classes);
      replaceArr(STAFF_PERMISSIONS, data.staff);
      replaceArr(PENDING_STUDENTS, data.pending);
      replaceArr(ASSIGNMENTS, data.assignments);
      replaceArr(STUDENTS, data.students);
      replaceArr(SUBMISSIONS, data.submissions);
      ATTENDANCE_DOCS = data.attendance || [];
      if (LEVELS.length && !LEVELS.some(l => l.id === state.selectedLevelId)) {
        state.selectedLevelId = LEVELS[0].id;
      }
      recomputeDerivedStats();
      showLoggedInShell();

      unsubscribeTeacherAll = subscribeTeacherCollections({
        onClasses: (list) => { replaceArr(CLASSES, list); recomputeDerivedStats(); if (state.userRole !== 'student' && !state.previewStudent) renderTeacher(); },
        onStudents: (list) => { replaceArr(STUDENTS, list); recomputeDerivedStats(); if (state.userRole !== 'student' && !state.previewStudent) renderTeacher(); },
        onPending: (list) => { replaceArr(PENDING_STUDENTS, list); if (state.userRole !== 'student' && !state.previewStudent) renderTeacher(); },
        onAssignments: (list) => { replaceArr(ASSIGNMENTS, list); recomputeDerivedStats(); if (state.userRole !== 'student' && !state.previewStudent) renderTeacher(); },
        onSubmissions: (list) => { replaceArr(SUBMISSIONS, list); recomputeDerivedStats(); if (state.userRole !== 'student' && !state.previewStudent) renderTeacher(); },
        onStaff: (list) => { replaceArr(STAFF_PERMISSIONS, list); if (state.userRole !== 'student' && !state.previewStudent) renderTeacher(); }
      });
      return;
    }

    const stu = await getStudentByEmail(email);
    if (stu) {
      state.userRole = 'student';
      state.userName = stu.name || user.displayName || email;
      state.currentStudent = stu;
      const sData = await loadStudentPortalData(stu.classId);
      replaceArr(CLASSES, sData.classes);
      replaceArr(ASSIGNMENTS, sData.assignments);
      replaceArr(STUDENTS, sData.classmates);
      replaceArr(SUBMISSIONS, sData.submissions);
      recomputeDerivedStats();
      const me = STUDENTS.find(x => String(x.id) === String(stu.id));
      if (me) state.currentStudent = me;

      // Khôi phục trạng thái bài Speaking Q&A đã nộp từ Firestore
      SUBMISSIONS.filter(sb => String(sb.studentId) === String(stu.id) && sb.type === 'speaking_qa').forEach(sb => {
        if (!state.speakingSubmitted) state.speakingSubmitted = {};
        if (!state.speakingGrades) state.speakingGrades = {};
        if (!state.dictQaTexts) state.dictQaTexts = {};
        state.speakingSubmitted[sb.assignmentId] = true;
        if (sb.grades) state.speakingGrades[sb.assignmentId] = sb.grades;
        if (sb.dictationText) state.dictQaTexts[sb.assignmentId] = sb.dictationText;
      });

      showLoggedInShell();

      unsubscribeStudentDoc = subscribeToStudentDoc(email, async (freshStu) => {
        if (!freshStu) return;
        const classChanged = freshStu.classId !== state.currentStudent?.classId;
        state.currentStudent = { ...(state.currentStudent || {}), ...freshStu };
        state.userName = freshStu.name || state.userName;
        if (classChanged) {
          const nextData = await loadStudentPortalData(freshStu.classId);
          replaceArr(CLASSES, nextData.classes);
          replaceArr(ASSIGNMENTS, nextData.assignments);
          replaceArr(STUDENTS, nextData.classmates);
          replaceArr(SUBMISSIONS, nextData.submissions);
          recomputeDerivedStats();
          renderStudent();
        }
      });
      return;
    }

    // Học viên mới đăng nhập nhưng chưa được xếp lớp
    state.userRole = 'student';
    state.userName = user.displayName || email;
    state.currentStudent = null;
    const classesList = await loadClassesList();
    replaceArr(CLASSES, classesList);
    replaceArr(ASSIGNMENTS, []);
    replaceArr(STUDENTS, []);
    showLoggedInShell();
    const pending = await getPendingByEmail(email);
    if (pending) {
      showToast('Tài khoản đang chờ Admin duyệt xếp lớp (' + (pending.targetClass || '') + ').');
    }
  } catch (err) {
    console.error('resolveUserSession error:', err);
    showToast('Lỗi tải dữ liệu Firebase: ' + (err.message || err.code || err));
  }
}

onAuthChange(resolveUserSession);

window.handleGoogleLogin = async function () {
  const err = document.getElementById('loginError');
  if (err) err.classList.add('hidden');
  try {
    await loginWithGoogle();
  } catch (e) {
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
      const code = e?.code ? `${e.code}: ` : '';
      if (e && (e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password' || e.code === 'auth/user-not-found')) {
        err.textContent = `${code}Email hoặc mật khẩu không đúng (nếu trước đó bạn đăng nhập bằng Google, hãy bấm 'Quên mật khẩu?' để đặt mật khẩu hoặc dùng nút Google).`;
      } else {
        err.textContent = `${code}${e?.message || 'Đăng nhập thất bại.'}`;
      }
      err.classList.remove('hidden');
    }
  }
};

window.handleForgotPassword = async function () {
  const email = (document.getElementById('loginEmail')?.value || '').trim().toLowerCase();
  const err = document.getElementById('loginError');
  if (err) err.classList.add('hidden');
  if (!email) {
    const msg = 'Vui lòng nhập Gmail của bạn vào ô trên trước rồi bấm Quên mật khẩu!';
    if (err) { err.textContent = msg; err.classList.remove('hidden'); }
    showToast(msg);
    return;
  }
  try {
    await sendResetPassword(email);
    showToast('Đã gửi link đặt lại mật khẩu tới ' + email);
  } catch (e) {
    const msg = 'Lỗi gửi email đặt lại mật khẩu: ' + (e.message || e.code);
    if (err) { err.textContent = msg; err.classList.remove('hidden'); }
    showToast(msg);
  }
};

window.handleStudentRegister = async function () {
  const n = document.getElementById('regStuName')?.value.trim();
  const e = document.getElementById('regStuEmail')?.value.trim().toLowerCase();
  const pw = document.getElementById('regStuPass')?.value || '';
  const pw2 = document.getElementById('regStuPass2')?.value || '';
  const clsId = document.getElementById('regStuClass')?.value || CLASSES[0]?.id || 'A1';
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
    showToast('Đã tạo tài khoản cho ' + n + ' và gửi yêu cầu chờ duyệt!');
  } catch (err) {
    if (errBox) {
      errBox.textContent = 'Lỗi tạo tài khoản: ' + (err.message || err.code);
      errBox.classList.remove('hidden');
    }
  }
};

window.submitJoinClassRequest = async function () {
  const n = (document.getElementById('joinName')?.value || state.userName || '').trim();
  const p = (document.getElementById('joinPhone')?.value || '').trim();
  const clsId = document.getElementById('joinClassSel')?.value || CLASSES[0]?.id || 'A1';
  if (!n || !p) { showToast('Vui lòng nhập Họ tên và SĐT/Zalo!'); return; }
  try {
    await addPendingStudent({ name: n, email: state.userEmail, phone: p, targetClass: clsId });
    document.getElementById('joinSentNotice')?.classList.remove('hidden');
    showToast('Đã gửi yêu cầu vào lớp!');
  } catch (err) {
    showToast('Lỗi gửi yêu cầu: ' + (err.message || err.code));
  }
};

window.logout = async function () {
  cleanupRealtimeListeners();
  try { await logoutUser(); } catch (_) {}
};

window.saveProfile = async function () {
  const n = (document.getElementById('profName')?.value || '').trim();
  const p = (document.getElementById('profPhone')?.value || '').trim();
  if (!n) { showToast('Tên không được để trống!'); return; }
  const isStaff = state.userRole === 'admin' || state.userRole === 'coteacher';
  try {
    await updateCurrentUserProfile(n, p, isStaff, state.userEmail);
    state.userName = n;
    state.userPhone = p;
    if (state.currentStudent) {
      state.currentStudent.name = n;
      state.currentStudent.phone = p;
    }
    const badge = document.getElementById('headerUserBadge');
    if (badge) badge.textContent = n;
    closeModal();
    showToast('Đã cập nhật thông tin cá nhân!');
  } catch (err) {
    showToast('Lỗi cập nhật hồ sơ: ' + (err.message || err.code));
  }
};

window.submitSmartPush = async function (ids) {
  if (!ids || !ids.length) { showToast('Chọn ít nhất 1 lớp!'); return; }
  const t = document.getElementById('pushTitle')?.value.trim() || 'Bài tập mới';
  const w = document.getElementById('pushWeek')?.value || WEEKS_LIST[0];
  const sess = document.getElementById('pushSession')?.value.trim() || 'Buổi 1';
  const mode = (document.getElementById('pushTabDictQa')?.classList.contains('active'))
    ? 'Nghe chép & Trả lời'
    : (document.getElementById('pushTabShadow')?.classList.contains('active') ? 'Nghe & Shadowing' : 'Trắc nghiệm');

  const isShadow = mode === 'Nghe & Shadowing';
  const isDictQa = mode === 'Nghe chép & Trả lời';
  const docxFile = document.getElementById(isShadow ? 'pushShadowDocx' : 'pushQuizDocx')?.files?.[0] || null;
  const audioFileObj = document.getElementById(isDictQa ? 'pushDictQaAudio' : 'pushShadowAudio')?.files?.[0] || null;

  showToast('Đang xử lý & lưu bài tập lên Firebase...');
  try {
    let wordFile = isShadow || isDictQa ? '' : 'De-bai.docx';
    let contentText = '';
    let questions = [];
    let lines = [];
    if (docxFile) {
      const parsed = await extractDocxText(docxFile);
      wordFile = parsed.name;
      contentText = parsed.contentText;
      if (mode === 'Trắc nghiệm' && contentText && typeof parseWordWorksheet === 'function') {
        questions = parseWordWorksheet(contentText);
      } else if (isShadow && contentText) {
        lines = parseShadowingLines(contentText);
      }
    }

    let audioUrl = '';
    if (audioFileObj) {
      showToast('Đang tải audio lên Cloudinary...');
      audioUrl = await uploadAudioToCloudinary(audioFileObj, audioFileObj.name);
    }

    const trTxt = isDictQa ? (document.getElementById('pushDictQaPaste')?.value || '').trim() : '';
    const spQs = isDictQa ? (document.getElementById('pushDictQaQuestions')?.value || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean) : [];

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
      due: '30/11 · 21:00',
      done: '0 HS',
      open: true
    };
    await createAssignment(newAssign);
    if (!ASSIGNMENTS.some(a => String(a.id) === newAssign.id)) {
      ASSIGNMENTS.unshift(newAssign);
    }
    state.expandedWeeks[w] = true;
    if (!state.expandedSessions) state.expandedSessions = {};
    state.expandedSessions[w + '::' + sess] = true;
    closeModal();
    recomputeDerivedStats();
    renderTeacher();
    showToast(`Đã giao bài "${t}" cho ${ids.length} lớp!`);
  } catch (err) {
    console.error('submitSmartPush error:', err);
    showToast('Lỗi giao bài: ' + (err.message || err.code || err));
  }
};

window.deleteAssignment = async function (assignId) {
  if (!confirm('Xóa bài tập này khỏi hệ thống?')) return;
  try {
    await deleteAssignmentDoc(String(assignId));
    try { await deleteSubmissionsByAssignment(String(assignId)); } catch (_) {}
    const idx = ASSIGNMENTS.findIndex(x => String(x.id) === String(assignId));
    if (idx >= 0) ASSIGNMENTS.splice(idx, 1);
    state.page = 'class';
    state.assignEditMode = false;
    recomputeDerivedStats();
    renderTeacher();
    showToast('Đã xóa bài tập!');
  } catch (err) {
    showToast('Lỗi xóa bài tập: ' + (err.message || err.code));
  }
};

window.saveAssignmentEdits = async function (assignId) {
  const a = ASSIGNMENTS.find(x => String(x.id) === String(assignId));
  if (!a) return;
  const title = (document.getElementById('assignEditTitle')?.value || a.title || '').trim();
  const contentText = (document.getElementById('assignEditContent')?.value ?? a.contentText ?? '').trim();
  const patch = { title, contentText };
  if ((a.type || '').includes('Trắc nghiệm') && typeof parseWordWorksheet === 'function') {
    patch.questions = parseWordWorksheet(contentText);
  } else if ((a.type || '').includes('Shadowing')) {
    patch.lines = parseShadowingLines(contentText);
  }
  try {
    await updateAssignment(String(assignId), patch);
    Object.assign(a, patch);
    state.assignEditMode = false;
    renderTeacher();
    showToast('Đã lưu thay đổi bài tập!');
  } catch (err) {
    showToast('Lỗi lưu bài tập: ' + (err.message || err.code));
  }
};

window.saveEditClass = async function (clsId) {
  const cls = CLASSES.find(c => c.id === clsId);
  if (!cls) return;
  const n = document.getElementById('ecName')?.value.trim();
  if (!n) { showToast('Tên lớp không được để trống!'); return; }
  const daysRaw = (document.getElementById('ecDays')?.value || '').split(',').map(x => x.trim()).filter(Boolean);
  const nextDays = daysRaw.length ? daysRaw : cls.days;
  const nextTime = document.getElementById('ecTime')?.value.trim() || cls.time;
  try {
    const updated = { ...cls, name: n, days: nextDays, time: nextTime };
    await createClass(updated);
    cls.name = n;
    cls.days = nextDays;
    cls.time = nextTime;
    closeModal();
    renderTeacher();
    showToast('Đã cập nhật lớp ' + n);
  } catch (err) {
    showToast('Lỗi cập nhật lớp: ' + (err.message || err.code));
  }
};

window.saveNewClass = async function () {
  const lvName = document.getElementById('ncLevel')?.value.trim() || 'LV1 · Tiếng Anh Nền tảng';
  const name = document.getElementById('ncName')?.value.trim();
  const time = document.getElementById('ncTime')?.value.trim() || '19:30';
  if (!name) { showToast('Vui lòng nhập tên lớp!'); return; }
  try {
    let lv = LEVELS.find(l => l.name.toLowerCase() === lvName.toLowerCase());
    if (!lv) {
      lv = { id: 'LV' + (LEVELS.length + 1), name: lvName };
      await createLevel(lv);
      LEVELS.push(lv);
    }
    const id = 'C' + Date.now().toString().slice(-4);
    const cls = { id, levelId: lv.id, name, days: ['T2', 'T4'], time, startDate: '2026-09-01', endDate: '2027-01-01', pinned: false };
    await createClass(cls);
    CLASSES.push({ ...cls, students: 0, submitted: 0, avg: 0, unsubmitted: 0, flagged: 0 });
    closeModal();
    renderTeacher();
    showToast('Đã tạo ' + name);
  } catch (err) {
    showToast('Lỗi tạo lớp: ' + (err.message || err.code));
  }
};

window.approvePending = async function (pid) {
  if (CLASSES.length === 0) {
    showToast('Chưa có lớp học nào! Vui lòng tạo lớp trước khi duyệt học viên.');
    return;
  }
  const sel = document.getElementById('sel-' + pid);
  const clsId = sel ? sel.value : '';
  const clsExists = CLASSES.find(c => c.id === clsId);
  if (!clsExists) { showToast('Lớp đã chọn không tồn tại!'); return; }
  const idx = PENDING_STUDENTS.findIndex(x => String(x.id) === String(pid));
  if (idx < 0) return;
  const p = PENDING_STUDENTS[idx];
  try {
    const stuObj = { classId: clsId, name: p.name, email: p.email, phone: p.phone || '', totalSessions: 15 };
    const newId = await addStudent(stuObj);
    await deletePendingStudent(p.email || pid);
    PENDING_STUDENTS.splice(idx, 1);
    STUDENTS.unshift({ id: newId, ...stuObj, done: '0/0', avg: 0, tier: 'chualam', present: 0, absent: 0, todayAtt: 'present', flagNote: '', subs: [] });
    recomputeDerivedStats();
    renderTeacher();
    showToast('Đã duyệt ' + p.name + ' vào ' + clsExists.name + '!');
  } catch (err) {
    showToast('Lỗi duyệt học viên: ' + (err.message || err.code));
  }
};

window.rejectPending = async function (pid) {
  const idx = PENDING_STUDENTS.findIndex(x => String(x.id) === String(pid));
  if (idx < 0) return;
  const p = PENDING_STUDENTS[idx];
  try {
    await deletePendingStudent(p.email || pid);
    PENDING_STUDENTS.splice(idx, 1);
    renderTeacher();
    showToast('Đã từ chối yêu cầu của ' + p.name);
  } catch (err) {
    showToast('Lỗi xóa yêu cầu: ' + (err.message || err.code));
  }
};

window.kickStudent = async function (id) {
  const idx = STUDENTS.findIndex(s => String(s.id) === String(id));
  if (idx < 0) return;
  const stu = STUDENTS[idx];
  if (!confirm(`Xóa học viên ${stu.name} khỏi lớp?`)) return;
  try {
    await deleteStudent(stu.email || stu.id);
    STUDENTS.splice(idx, 1);
    recomputeDerivedStats();
    renderTeacher();
    showToast('Đã xóa ' + stu.name + ' khỏi lớp.');
  } catch (err) {
    showToast('Lỗi xóa học viên: ' + (err.message || err.code));
  }
};

window.addManualStudent = async function () {
  const name = document.getElementById('addStuName')?.value.trim();
  const phone = document.getElementById('addStuPhone')?.value.trim() || '';
  const email = document.getElementById('addStuEmail')?.value.trim().toLowerCase();
  const classId = document.getElementById('addStuClass')?.value || CLASSES[0]?.id;
  if (!name || !email || !classId) { showToast('Vui lòng nhập đủ Họ tên, Gmail và Lớp!'); return; }
  try {
    const stuObj = { classId, name, email, phone, totalSessions: 15 };
    const newId = await addStudent(stuObj);
    STUDENTS.unshift({ id: newId, ...stuObj, done: '0/0', avg: 0, tier: 'chualam', present: 0, absent: 0, todayAtt: 'present', flagNote: '', subs: [] });
    recomputeDerivedStats();
    renderTeacher();
    showToast('Đã thêm học viên ' + name);
  } catch (err) {
    showToast('Lỗi thêm học viên: ' + (err.message || err.code));
  }
};

window.addStaffPermission = async function () {
  const email = document.getElementById('stfEmail')?.value.trim().toLowerCase();
  const name = document.getElementById('stfName')?.value.trim() || email;
  const role = document.getElementById('stfRole')?.value || 'Giáo viên phụ';
  if (!email) { showToast('Vui lòng nhập Gmail!'); return; }
  const allowedClasses = role === 'Admin' ? ['ALL'] : [CLASSES[0]?.id || 'ALL'];
  try {
    await upsertStaffPermission({ email, name, role, allowedClasses });
    const ex = STAFF_PERMISSIONS.find(s => s.email.toLowerCase() === email);
    if (ex) Object.assign(ex, { name, role, allowedClasses });
    else STAFF_PERMISSIONS.push({ email, name, role, allowedClasses });
    renderTeacher();
    showToast('Đã cấp quyền cho ' + email);
  } catch (err) {
    showToast('Lỗi cấp quyền: ' + (err.message || err.code));
  }
};

window.startExam = function (assignId) {
  if (assignId) {
    state.examAssignId = assignId;
    state.currentAssignId = assignId;
  } else {
    state.examAssignId = state.examAssignId || state.currentAssignId || ASSIGNMENTS[0]?.id || '';
  }
  state.stuPageMode = 'exam';
  state.examAnswers = {};
  state.examSubmitted = false;
  state.examFilter = 'all';
  state.examSeconds = 0;
  state.examSectionIdx = 0;
  clearInterval(state.examTimerRef);
  state.examTimerRef = setInterval(() => {
    state.examSeconds++;
    const el = document.getElementById('examTimerText');
    if (el) el.textContent = String(Math.floor(state.examSeconds / 60)).padStart(2, '0') + ':' + String(state.examSeconds % 60).padStart(2, '0');
  }, 1000);
  renderStudent();
};

window.submitExam = async function () {
  const assign = ASSIGNMENTS.find(a => String(a.id) === String(state.examAssignId || state.currentAssignId)) || ASSIGNMENTS[0];
  const stu = state.currentStudent;
  if (!confirm('Sau khi nộp bài sẽ khóa và không thể làm lại. Bạn chắc chắn muốn nộp?')) return;

  clearInterval(state.examTimerRef);
  state.examSubmitted = true;

  const activeQs = getActiveExamQuestions();
  let rightCount = 0;
  let blankCount = 0;
  const compactAnswers = {};
  activeQs.forEach(q => {
    const raw = (state.examAnswers[q.id] || '').trim();
    compactAnswers[q.id] = raw;
    if (!raw) blankCount++;
    if (q.ans && String(q.ans).trim() && raw.toLowerCase() === String(q.ans).trim().toLowerCase()) {
      rightCount++;
    }
  });

  const scoreNum = Number(((rightCount / Math.max(1, activeQs.length)) * 10).toFixed(1));
  const mins = String(Math.floor(state.examSeconds / 60)).padStart(2, '0');
  const secs = String(state.examSeconds % 60).padStart(2, '0');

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
        flag: state.examSeconds < 20 ? `Nộp trong ${state.examSeconds} giây` : '',
        answers: compactAnswers,
        locked: true,
        attemptsCount: 1
      };
      await saveSubmission(subDoc);
      const exIdx = SUBMISSIONS.findIndex(x => String(x.id) === subId);
      if (exIdx >= 0) SUBMISSIONS[exIdx] = subDoc;
      else SUBMISSIONS.unshift(subDoc);
      recomputeDerivedStats();
    } catch (err) {
      console.error('submitExam save error:', err);
      showToast('Đã chấm điểm nhưng lỗi lưu Firestore: ' + (err.message || err.code));
    }
  }

  renderStudent();
  showToast(`Đã nộp bài: ${scoreNum}/10 điểm!`);
};

window.submitShadowingWork = async function () {
  const activeShadowAssign = ASSIGNMENTS.find(x => String(x.id) === String(state.shadowAssignId)) || ASSIGNMENTS.find(x => (x.type || '').includes('Shadowing')) || null;
  const activeLines = (activeShadowAssign && Array.isArray(activeShadowAssign.lines) && activeShadowAssign.lines.length > 0)
    ? activeShadowAssign.lines
    : SHADOWING_LINES;
  let totalPct = 0;
  let counted = 0;
  const lineDetails = activeLines.map(ln => {
    const dText = state.dictationInputs[ln.id] || '';
    const dRes = dText.trim() ? compareWords(ln.en, dText) : null;
    const sText = state.speechInputs[ln.id] || '';
    const sRes = state.speechResults[ln.id] || (sText.trim() ? compareWords(ln.en, sText) : null);
    const bestPct = Math.max(dRes ? dRes.pct : 0, sRes ? sRes.pct : 0);
    if (dRes || sRes) { totalPct += bestPct; counted++; }
    return {
      id: ln.id, en: ln.en,
      dictText: dText, dictPct: dRes ? dRes.pct : 0, dictMissed: dRes ? dRes.missed : [],
      speechText: sText, speechPct: sRes ? sRes.pct : 0, speechMissed: sRes ? sRes.missed : []
    };
  });
  const finalScore = counted ? ((totalPct / activeLines.length) / 10).toFixed(1) : '0.0';

  const stu = state.currentStudent;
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
      const exIdx = SUBMISSIONS.findIndex(x => String(x.id) === subId);
      if (exIdx >= 0) SUBMISSIONS[exIdx] = subDoc;
      else SUBMISSIONS.unshift(subDoc);
      recomputeDerivedStats();
    } catch (err) {
      console.error('submitShadowingWork save error:', err);
    }
  }
  showToast('Đã nộp bài Shadowing: ' + finalScore + '/10 điểm!');
};

window.submitSpeakingQA = async function (assignId, qLen) {
  const recs = (state.speakingRecords && state.speakingRecords[assignId]) || {};
  const count = Object.keys(recs).length;
  if (count === 0) { showToast('Bạn chưa ghi âm câu nào!'); return; }

  const dqAssign = ASSIGNMENTS.find(x => String(x.id) === String(assignId)) || {};
  const spQs = Array.from({ length: qLen }, (_, i) => (dqAssign.speakingQuestions && dqAssign.speakingQuestions[i]) || ('Câu hỏi ' + (i + 1) + ' trong Audio'));
  const transcriptContext = dqAssign.transcriptText || '';
  const dictVal = (state.dictQaTexts && state.dictQaTexts[assignId]) || '';

  if (!state.speakingSubmitted) state.speakingSubmitted = {};
  if (!state.speakingGrades) state.speakingGrades = {};
  state.speakingGrades[assignId] = {};

  showToast('Đang gửi ghi âm tới AI Groq để chấm điểm...');

  try {
    let sumScore = 0;
    for (let i = 0; i < qLen; i++) {
      const rec = recs[i];
      if (!rec || !rec.blob) {
        state.speakingGrades[assignId][i] = {
          score: '0.0',
          transcript: '(Chưa ghi âm)',
          feedback: 'Chưa có câu trả lời cho câu hỏi này.'
        };
        continue;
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
      sumScore += parseFloat(safeScore);
      state.speakingGrades[assignId][i] = {
        score: safeScore,
        transcript: data.transcript || '(Không có nội dung)',
        feedback: data.feedback || ''
      };
    }

    const avgScore = (sumScore / Math.max(1, qLen)).toFixed(1);
    state.speakingSubmitted[assignId] = true;

    const stu = state.currentStudent;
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
        grades: state.speakingGrades[assignId],
        locked: true
      };
      await saveSubmission(subDoc);
      const exIdx = SUBMISSIONS.findIndex(x => String(x.id) === subId);
      if (exIdx >= 0) SUBMISSIONS[exIdx] = subDoc;
      else SUBMISSIONS.unshift(subDoc);
      recomputeDerivedStats();
    }

    renderStudent();
    showToast(`Đã chấm xong (${avgScore}/10) và khóa bài thành công!`);
  } catch (err) {
    console.error('submitSpeakingQA error:', err);
    showToast('Lỗi chấm điểm Speaking: ' + (err.message || err));
  }
};
