// Checks for this sandbox. Run: node rhce-task-sandbox-exam-1/tools/sandbox-test.js
// It loads the script blocks straight out of the published page, so it tests what ships:
// the model answer of every task is replayed through the simulated shell and must leave
// the task in place; each task must also stand on the tasks its "Set up" button builds;
// known mistakes must produce the error the real tool would print; graded mode is
// driven through the page's own interface code; and the page's Content Security
// Policy must match the scripts that ship.
const fs = require("fs"), vm = require("vm"), crypto = require("crypto");
const page = fs.readFileSync(__dirname + "/../index.html", "utf8");
const blocks = [...page.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map(m => m[1]);
const engine = blocks[1].slice(0, blocks[1].indexOf("// ===ENGINE-END===\n"));
const ui = blocks[1].slice(blocks[1].indexOf("// ===LAB UI==="));
const prereqSrc = (ui.match(/const PREREQ = ({[^;]*});/) || [])[1];
const ctx = { console }; ctx.globalThis = ctx; ctx.self = ctx; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(blocks[0] + "\n" + engine + "\n;globalThis.__x={EXAM,gradeQuestion,newEnv,makeShell,P,PROJ,HOME,USER,HOSTS,nodeOf,PREREQ:" + prereqSrc + "};", ctx);
const X = ctx.__x;
let fail = 0, count = 0;
function check(label, cond, detail){ count++; if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && detail) console.log("     " + String(detail).split("\n").join("\n     ")); }
function says(label, text, re){ check(label, re.test(text), "output was:\n" + text); }

function session(){
  const env = X.newEnv(), lines = [], editQ = [];
  const sh = X.makeShell(env, { out: s => lines.push(s), clear: () => {}, edit: (req, done) => { const t = editQ.shift(); if (t !== undefined && t !== null && !req.ro) sh.save(req, t); done(); } });
  const s = { env, sh, lines, mark: 0 };
  s.cmd = (line, input) => {
    s.mark = lines.length; sh.feed(line);
    (input || []).forEach(i => { if (!sh.pending) throw new Error("no prompt for input after: " + line); sh.feed(i); });
    if (sh.pending) throw new Error("dangling prompt after: " + line + " -> " + sh.pending.text);
    return lines.slice(s.mark).join("\n");
  };
  s.write = (rel, text) => { editQ.push(text); return s.cmd("vim " + rel); };
  s.run = step => step.vim !== undefined ? s.write(step.vim, step.text) : (step.text !== undefined && editQ.push(step.text), s.cmd(step.sh, step.input));
  // A task starts as root in /root when it says so, otherwise as the exam account in the project directory.
  s.task = (q, mut) => {
    if (q.start === "root") { env.user = "root"; env.cwd = "/root"; env.su = []; }
    else { env.user = X.USER; env.cwd = X.PROJ; env.su = [{ user: "root", cwd: "/root" }]; }
    let steps = q.steps.map(x => Object.assign({}, x)); if (mut) steps = mut(steps) || steps;
    return steps.map(s.run).join("\n");
  };
  s.as = () => { env.user = X.USER; env.cwd = X.PROJ; env.su = [{ user: "root", cwd: "/root" }]; };
  return s;
}
const Q = id => X.EXAM.find(q => q.id === id);
const grade = (s, id) => X.gradeQuestion(Q(id), s.env);
function full(label, s, id){ const g = grade(s, id); check(label + " -> " + g.got + "/" + g.of, g.got === g.of, g.res.filter(r => !r.ok).map(r => "x " + r.msg).concat(g.notes).join("\n")); }
const edit = (file, fn) => steps => steps.map(st => st.vim === file ? Object.assign({}, st, { text: fn(st.text) }) : st);
const upTo = (ids, muts) => { const s = session(); ids.forEach(id => s.task(Q(id), muts && muts[id])); return s; };

console.log("== the page ==");
const csp = (page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/) || [])[1] || "";
const scripts = [...page.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
check("the page declares a policy that blocks everything by default", /default-src 'none'/.test(csp) && !/script-src[^;]*unsafe/.test(csp), csp);
scripts.forEach((sc, i) => check("script " + (i + 1) + " of " + scripts.length + " is allowed by its hash", csp.indexOf("'sha256-" + crypto.createHash("sha256").update(sc).digest("base64") + "'") >= 0, "a script changed after the policy was written"));
try { new Function(blocks[1]); check("the main script parses", true); } catch (e) { check("the main script parses", false, e.message); }
check("graded mode is in the top bar: a switch, a clock and an End and grade button", /<button class="tbbtn" id="gradebtn"/.test(page) && /id="examclock" hidden>/.test(page) && /<button class="tbbtn" id="endbtn" hidden>/.test(page));
check("the interface grades in three places only: to see whether a task is in place, for Check my work, and when a graded attempt ends", (ui.match(/gradeQuestion\(/g) || []).length === 3 && /function checkWork\(q\)/.test(ui) && /function finishExam\(auto\)/.test(ui));
check("the Jump in switch is in the top bar and is wired to the task list", /<button class="tbbtn" id="jumpbtn"/.test(page) && /function jumpIn\(q\)/.test(ui) && /if \(store\.jump && !graded\(\) && i >= 0\) jumpIn\(QUESTIONS\[i\]\);/.test(ui));
check("there are 16 tasks, numbered 1 to 16", X.EXAM.length === 16 && X.EXAM.every((q, i) => q.id === "Q" + (i + 1)));

console.log("== model answers, replayed in order through the shell, must leave every task in place ==");
{ const s = session(); X.EXAM.forEach(q => { const o = s.task(q); full(q.id + " " + q.title, s, q.id); // Task 9 is the exception: its 1500 MiB attempt is meant to fail on one node and be rescued.
  if (q.id !== "Q9" && /fatal:|FAILED|UNREACHABLE|ERROR!|command not found/.test(o)) check(q.id + " runs without an error line", false, o); }); }

console.log("== an untouched system must meet no requirement of any task ==");
X.EXAM.forEach(q => { const g = X.gradeQuestion(q, X.newEnv()); check(q.id + " empty -> " + g.got + "/" + g.of, g.got === 0, g.res.filter(r => r.ok).map(r => "met on a bare system: " + r.msg).join("\n")); });

console.log("== each task must stand on exactly the tasks its Set up button builds ==");
X.EXAM.forEach(q => { const s = upTo((X.PREREQ[q.id] || []).concat([q.id])); full(q.id + " after " + ((X.PREREQ[q.id] || []).join(", ") || "nothing"), s, q.id); });

console.log("== the engine is the one the Exam 2 sandbox ships ==");
{ const other = fs.readFileSync(__dirname + "/../../rhce-task-sandbox-exam-2/index.html", "utf8");
  const ob = [...other.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map(m => m[1]);
  const strip = t => t.replace(/\/\/ ===LAB-START===[\s\S]*?\/\/ ===LAB-END===\n/, "").replace(/\/\/ ===TASKS-START===[\s\S]*?\/\/ ===TASKS-END===\n/, "").replace(/\/\/ ===LAB UI CONFIG-START===[\s\S]*?\/\/ ===LAB UI CONFIG-END===\n/, "");
  check("the YAML parser is the same", blocks[0] === ob[0]);
  check("outside the lab, the tasks and the page text, the two pages run the same code", strip(blocks[1]) === strip(ob[1]), "rebuild one page from the other"); }

console.log("== the terminal must say what the real tools say ==");
let s, o;
const N1 = X.HOSTS[0], N4 = X.HOSTS[3];
s = session();
s.cmd("useradd student"); s.cmd("echo student | passwd --stdin student");
says("sudo before the sudoers rule exists", (s.cmd("su - student"), s.cmd("sudo dnf install -y ansible-core")), /student is not in the sudoers file/);
s.cmd("exit"); s.cmd("echo 'student ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/student"); s.cmd("su - student");
says("sudo once /etc/sudoers.d/student names the user", s.cmd("sudo dnf install -y ansible-core"), /Installed:\n  ansible-core/);
s.cmd("ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519");
check("ssh-keygen -t ed25519 writes ~/.ssh/id_ed25519", /^ssh-ed25519 /.test((s.env.fs[X.HOME + "/.ssh/id_ed25519.pub"] || {}).x || ""));
says("ssh-copy-id to an account that does not exist on the node", s.cmd("ssh-copy-id student@" + N1, ["student"]), /Permission denied/);
s.cmd("exit");
says("a wrong chain stops at the failing command on the node", s.cmd("ssh root@" + N1 + " \"useradd student && useradd student && echo never\"", ["pw"]), /already exists(?![\s\S]*never)/);
s.cmd("ssh root@" + N1 + " \"echo student | passwd --stdin student\"", ["pw"]);
s.cmd("su - student");
says("ssh-copy-id once the account has a password", s.cmd("ssh-copy-id student@" + N1, ["student"]), /Number of key\(s\) added: 1/);
says("the key now logs in, but sudo still asks for a password", s.cmd("ssh " + N1 + " 'sudo -n true && echo OK'"), /a password is required(?![\s\S]*OK)/);

s = upTo(["Q1"]); s.as();
says("after task 1 every node answers a ping", s.cmd("ansible all -m ping"), new RegExp(N4 + " \\| SUCCESS[\\s\\S]*pong"));
says("a module from a collection that task 4 has not installed yet", (s.write("t.yml", "---\n- name: T\n  hosts: all\n  become: true\n  tasks:\n    - name: F\n      ansible.posix.firewalld:\n        service: http\n        state: enabled\n"), s.cmd("ansible-playbook t.yml")), /couldn't resolve module\/action 'ansible\.posix\.firewalld'/);
o = s.task(Q("Q3"));
says("task 3 before the repositories of task 2", o, /No package php available/);
says("repo.sh without -b is refused by the node", (s.write("repo.sh", Q("Q2").steps.find(x => x.vim === "repo.sh").text.replace(/ -b /g, " ")), s.cmd("bash repo.sh")), /Permission denied: '\/etc\/yum\.repos\.d\/BaseOS\.repo'/);
s.task(Q("Q2")); o = s.task(Q("Q3"));
says("task 3 after task 2 runs clean", o, /failed=0[\s\S]*failed=0[\s\S]*failed=0[\s\S]*failed=0/); check("   with no failure line", !/fatal:/.test(o), o);
says("the system role before its package is installed", (s.write("timesync.yml", Q("Q5").steps.find(x => x.vim === "timesync.yml").text), s.cmd("ansible-playbook timesync.yml")), /the role 'redhat\.rhel_system_roles\.timesync' was not found/);
s.task(Q("Q4")); o = s.task(Q("Q9"));
says("task 9: the volume group is missing on the fourth node", o, new RegExp("ok: \\[" + N4 + "\\] => {\\n    \"msg\": \"Volume group does not exist\""));
says("   the third node falls back to 800 MiB", o, new RegExp("fatal: \\[" + X.HOSTS[2] + "\\]: FAILED![^\\n]*insufficient free space[\\s\\S]*Could not create logical volume at that size[\\s\\S]*rescued=1"));
check("   and the volumes are 1500, 1500 and 800 MiB", [1500, 1500, 800].every((n, i) => X.nodeOf(s.env, X.HOSTS[i]).lvs["yellowtail/data"] === n));
s.task(Q("Q6")); s.task(Q("Q7")); o = s.task(Q("Q8"));
says("task 8: each role runs only on its own group", o, new RegExp("TASK \\[balancer : Ensure HAProxy is installed\\.\\] \\*+\\n(?:skipping: \\[[^\\]]+\\]\\n)*changed: \\[" + N4 + "\\]\\n[\\s\\S]*TASK \\[phpinfo : Ensure PHP is installed\\] \\*+\\n(?:skipping: \\[[^\\]]+\\]\\n)*changed: \\[" + X.HOSTS[1] + "\\]\\nchanged: \\[" + X.HOSTS[2] + "\\]\\n"));
says("   and the downloaded playbook as it comes does nothing useful yet", (s.cmd("wget http://10.1.10.121/roles.yml -O /tmp/roles.yml"), s.cmd("cat /tmp/roles.yml")), /haproxy_backend_servers:\n      - name: serverb\.lab\.example\.com\n        port: 80\n      - name: serverc\.lab\.example\.com\n        port: 80\s*$/);
s.task(Q("Q14")); o = s.task(Q("Q15"));
check("task 15: developers on the development and testing nodes, the manager on the production nodes", (() => { const u = h => X.nodeOf(s.env, h).users; return u(N1).bob && u(N1).fred && !u(N1).sally && u(X.HOSTS[1]).bob && u(X.HOSTS[1]).sally && u(X.HOSTS[2]).sally && !u(X.HOSTS[2]).bob && !u(N4).bob && !u(N4).sally; })(), o);
says("task 16: the old password no longer opens the vault", (s.task(Q("Q16")), s.cmd("ansible-vault view sal.yml", ["insecure4sure"])), /Decryption failed/);
o = s.task(Q("Q12"));
says("task 12: ls -ld shows the set-group-ID directory and the link", o, /servera \| CHANGED \| rc=0 >>\ndrwxrwsr-x\. 2 root devops \d+ \w{3} [ \d]\d \d\d:\d\d \/webdev\nlrwxrwxrwx\. 1 root root 7 \w{3} [ \d]\d \d\d:\d\d \/var\/www\/html\/webdev -> \/webdev/);
says("   and a path that is not there fails as ls does", s.cmd("ansible dev -m ansible.builtin.command -a 'ls -ld /nowhere'"), /servera \| FAILED \| rc=2 >>\nls: cannot access '\/nowhere': No such file or directory/);

console.log("== graded mode, driven through the page's own interface code against a stand-in for the browser ==");
{ const els = {}, ticks = [], saved = {};
  const el = () => ({ value: "", textContent: "", innerHTML: "", hidden: false, scrollTop: 0, scrollHeight: 0, style: {}, dataset: {}, title: "", className: "",
    classList: { add(){}, remove(){}, toggle(){} }, addEventListener(){}, appendChild(){}, focus(){}, scrollIntoView(){}, setSelectionRange(){},
    querySelector: () => null, querySelectorAll: () => [], getAttribute: () => null, getContext(){ throw new Error("no canvas"); } });
  const doc = { getElementById: id => els[id] || (els[id] = el()), createElement: el, addEventListener(){}, documentElement: el(), body: el() };
  const w = { console, document: doc, localStorage: { getItem: k => (k in saved ? saved[k] : null), setItem: (k, v) => { saved[k] = String(v); } },
    setInterval: f => { ticks.push(f); return ticks.length; }, setTimeout: () => 0, clearTimeout(){}, addEventListener(){}, getSelection: () => "", matchMedia: () => ({ matches: false }) };
  w.globalThis = w; w.self = w; w.window = w; vm.createContext(w);
  const run = code => vm.runInContext(code, w);
  let booted = true; try { run(blocks[0] + "\n" + blocks[1]); } catch (e) { booted = false; check("the page starts", false, e.stack); }
  if (booted) {
    const pct = () => run("examScore().pct"), blank = () => run("QUESTIONS.every(q => gradeQuestion(q, store.env).got === 0)");
    check("the page starts in sandbox mode, with the graded controls hidden", run("store.mode") === "sandbox" && els.endbtn.hidden && els.examclock.hidden && !els.jumpbtn.hidden);
    check("a sandbox task offers Check my work, and shows nothing until it is pressed", (run("goQuestion(0)"), /id='chkbtn'>Check my work</.test(els.stage.innerHTML) && !/reslist/.test(els.stage.innerHTML)));
    check("   on a bare system it lists every requirement of the task as not met", (run("checkWork(QUESTIONS[0])"), (els.stage.innerHTML.match(/<li class='no'>/g) || []).length === X.EXAM[0].checks.length && !/<li class='ok'>/.test(els.stage.innerHTML) && /CHECK — 0 of/.test(els.stage.innerHTML)));
    check("   once the task is done it lists every requirement as met", (run("applySteps(QUESTIONS[0]); checkWork(QUESTIONS[0])"), (els.stage.innerHTML.match(/<li class='ok'>/g) || []).length === X.EXAM[0].checks.length && !/<li class='no'>/.test(els.stage.innerHTML)));
    check("   the list goes away when another task is opened, and no score is kept", (run("goQuestion(1)"), !/reslist/.test(els.stage.innerHTML)) && run("store.exam") === null);
    { const n = run("QUESTIONS.length"); let okPrev = true, okSelf = true, okThen = true, why = "";
      for (let i = 1; i < n; i++) {
        run("wipeSession(-1)"); run("goQuestion(" + i + "); completePrev(QUESTIONS[" + i + "])");
        const bad = run("QUESTIONS.slice(0, " + i + ").filter(t => t.id !== QUESTIONS[" + i + "].id && !QUESTIONS.some(v => v.id === t.id && isDone(v))).map(taskNo).join(' ')");
        if (bad) { okPrev = false; why += "from task " + run("taskNo(QUESTIONS[" + i + "])") + ": not complete: " + bad + "\n"; }
        if (run("isDone(QUESTIONS[" + i + "])")) okSelf = false;
        if (!run("applySteps(QUESTIONS[" + i + "]), isDone(QUESTIONS[" + i + "])")) { okThen = false; why += "task " + run("taskNo(QUESTIONS[" + i + "])") + " cannot be completed after its predecessors\n"; }
      }
      check("Complete previous tasks, from every task in turn, completes every task before it", okPrev, why);
      check("   it leaves the task itself for the user", okSelf);
      check("   and the task can then be worked to a full check", okThen, why);
      run("wipeSession(-1)"); run("goQuestion(1)");
      check("   the button is on every task but the first", /id='donebtn'>Complete previous tasks</.test(els.stage.innerHTML) && (run("goQuestion(0)"), !/donebtn/.test(els.stage.innerHTML))); }
    run("wipeSession(-1)");
    run("sh.feed('touch /root/sandbox-file')");
    run("setMode('graded')");
    check("the switch turns graded mode on and hides Jump in and Reset sandbox", run("store.mode") === "graded" && els.jumpbtn.hidden && els.resetall.hidden && /on$/.test(els.gradebtn.textContent));
    check("no task opens before the attempt is started", (run("goQuestion(3)"), run("state.cur")) === -1 && run("store.exam") === null);
    run("startExam()");
    check("starting gives a bare system of its own and a full clock", run("store.exam.left") === 240 * 60000 && !run("!!store.env.fs['/root/sandbox-file']") && blank() && !els.endbtn.hidden && els.timeleft.textContent === "4:00:00");
    check("Jump in does nothing in graded mode, even if it was left on", (run("store.jump = true; goQuestion(5)"), blank()) && run("state.cur") === 5);
    check("a task page in a running attempt offers no answer, no set-up and no check", (run("checkWork(QUESTIONS[5]); completePrev(QUESTIONS[5])"), blank()) && !/ansbtn|prepbtn|resetbtn|chkbtn|donebtn|answerbox|reslist/.test(els.stage.innerHTML) && /GRADED MODE/.test(els.stage.innerHTML));
    run("store.jump = false; QUESTIONS.forEach(q => applySteps(q))");
    run("setMode('sandbox')");
    check("switching back returns the sandbox as it was left, untouched by the attempt", run("store.mode") === "sandbox" && run("!!store.env.fs['/root/sandbox-file']") && blank() && els.endbtn.hidden);
    check("   and both systems are written to storage", (run("persistNow()"), (() => { const s = JSON.parse(saved[run("LS_KEY")]); return s.mode === "sandbox" && !!s.alt && !!s.alt.env.fs && !!s.exam && !s.exam.done; })()));
    run("setMode('graded')"); run("finishExam(false)");
    check("ending the attempt grades every task once: the model answers score 100", run("store.exam.done") === true && Math.abs(pct() - 100) < 1e-9 && run("examScore().full") === X.EXAM.length, String(pct()));
    check("   the result screen says PASS and lists every task", /class='verdict pass'/.test(els.stage.innerHTML) && (els.stage.innerHTML.match(/<tr data-i=/g) || []).length === X.EXAM.length);
    check("   a graded task shows its requirements and offers the answer", (run("goQuestion(0)"), /class='reslist'/.test(els.stage.innerHTML) && /id='ansbtn'/.test(els.stage.innerHTML)));
    run("fsRm(store.env, PROJ)");
    check("   and work done after the end does not change the result", Math.abs(pct() - 100) < 1e-9);
    run("dropExam()"); run("startExam()"); run("finishExam(false)");
    check("an attempt with nothing done scores 0 and fails", pct() === 0 && (run("goQuestion(-1)"), /class='verdict fail'/.test(els.stage.innerHTML)));
    run("dropExam()"); run("startExam()"); run("store.exam.left = 0"); ticks.forEach(f => f());
    check("when the clock runs out the attempt is graded as it stands", run("store.exam.done") === true && run("store.exam.auto") === true);
    run("setMode('sandbox')"); run("startExam(); finishExam(false)");
    check("nothing can be started or graded from sandbox mode", run("store.mode") === "sandbox" && run("store.exam.auto") === true);
  }
}

// The terminal's colours: the painter is taken out of the page as it ships and given known output.
{ const src = require("fs").readFileSync(__dirname + "/../index.html", "utf8"), a = src.indexOf("// --- colour"), b = src.indexOf("// --- end colour");
  const paint = new Function("esc", src.slice(a, b) + ";return paintScroll;")(t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));
  const one = (line, cls) => paint([line]) === (cls ? "<span class='t-" + cls + "'>" + line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</span>" : line);
  check("colour: ok is green, changed yellow, skipped cyan, failed and unreachable red, warnings purple", one("ok: [servera]", "ok") && one("changed: [servera] => (item=a)", "chg") && one("skipping: [servera]", "skip") && one("fatal: [servera]: UNREACHABLE! => {\"changed\": false}", "bad") && one("ERROR! the playbook: x.yml could not be found", "bad") && one("[WARNING]: provided hosts list is empty", "warn"));
  check("colour: an ad hoc result keeps its colour to its closing brace, and no further", paint(["servera | CHANGED => {", "    \"changed\": true", "}", "next"]).split("\n").map(l => /t-chg/.test(l)).join() === "true,true,true,false" && paint(["servera | SUCCESS => {", "}"]).split("t-ok").length === 3);
  check("colour: a prompt line, a play header and plain output are left alone", one("[student@control ansible]$ ansible all -m ping", null) && one("TASK [Gathering Facts] *****", null) && one("total 4", null) && paint(["servera | CHANGED | rc=0 >>", "out", "[root@control ~]# ls", "out"]).split("t-chg").length === 3);
  check("colour: the recap colours the host by its worst result and each count that is not zero", (() => { const r = paint(["servera : ok=3    changed=1    unreachable=0    failed=0    skipped=2    rescued=0    ignored=0"]), f = paint(["serverb : ok=1    changed=0    unreachable=0    failed=1    skipped=0    rescued=0    ignored=0"]); return /^<span class='t-chg'>servera<\/span> : <span class='t-ok'>ok=3<\/span>    <span class='t-chg'>changed=1<\/span>    unreachable=0    failed=0    <span class='t-skip'>skipped=2<\/span>/.test(r) && /^<span class='t-bad'>serverb<\/span>/.test(f) && /<span class='t-bad'>failed=1<\/span>/.test(f) && !/changed=0</.test(f); })());
  check("colour: text from the terminal is escaped before it is painted", paint(["ok: [a] => <b>"]).indexOf("<b>") < 0 && paint(["<i>"]) === "&lt;i&gt;"); }
console.log(fail ? "\n" + fail + " of " + count + " CHECKS FAILED" : "\nALL " + count + " CHECKS PASSED");
process.exit(fail ? 1 : 0);
