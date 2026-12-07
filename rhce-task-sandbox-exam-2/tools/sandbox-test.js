// Checks for this sandbox. Run: node rhce-task-sandbox-exam-2/tools/sandbox-test.js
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
{ const s = session(); X.EXAM.forEach(q => { const o = s.task(q); full(q.id + " " + q.title, s, q.id); if (/fatal:|FAILED|UNREACHABLE|ERROR!|command not found/.test(o.replace(/fatal: [^\n]*\n\.\.\.ignoring/g, ""))) check(q.id + " runs without an error line", false, o); }); }

console.log("== an untouched system must meet no requirement of any task ==");
X.EXAM.forEach(q => { const g = X.gradeQuestion(q, X.newEnv()); check(q.id + " empty -> " + g.got + "/" + g.of, g.got === 0, g.res.filter(r => r.ok).map(r => "met on a bare system: " + r.msg).join("\n")); });

console.log("== each task must stand on exactly the tasks its Set up button builds ==");
X.EXAM.forEach(q => { const s = upTo((X.PREREQ[q.id] || []).concat([q.id])); full(q.id + " after " + ((X.PREREQ[q.id] || []).join(", ") || "nothing"), s, q.id); });

console.log("== the terminal must say what the real tools say ==");
let s, o;
s = session();
says("ansible before the package is installed", s.cmd("ansible --version"), /bash: ansible: command not found/);
says("su to a user that does not exist", s.cmd("su - automation"), /user automation does not exist/);
s.cmd("useradd automation"); s.cmd("echo devops | passwd --stdin automation");
check("echo PASSWORD | passwd --stdin sets the password", s.env.users.automation.pw === "devops");
s.cmd("su - automation");
says("the prompt shows the account and its home", s.sh.promptText(), /^\[automation@initials-ansible ~\]\$ $/);
says("dnf as a regular user", s.cmd("dnf install -y ansible"), /superuser privileges/);
says("sudo for a user outside the wheel group", s.cmd("sudo dnf install -y ansible"), /is not in the sudoers file/);
says("exit returns to root", s.cmd("exit") + s.sh.promptText(), /logout\[root@initials-ansible ~\]# $/);

s = upTo(["Q1"]); s.as();
says("automation before task 2: the login is refused", s.cmd("ansible all -m ping"), /UNREACHABLE![\s\S]*Permission denied \(publickey/);
s.cmd("echo ansible1 > /tmp/short");
says("a short host name does not resolve", s.cmd("ansible all -i /tmp/short -m ping"), /Could not resolve hostname ansible1/);
s.cmd("ssh-keygen", ["", "", ""]);
check("ssh-keygen writes the key pair", !!s.env.fs[X.HOME + "/.ssh/id_rsa"] && /^ssh-rsa /.test(s.env.fs[X.HOME + "/.ssh/id_rsa.pub"].x));
s.cmd("exit"); s.cmd("cd /home/automation/plays");
says("root without a password prompt is refused", s.cmd("ansible all -u root -m ping"), /UNREACHABLE![\s\S]*root@ansible1\.lab\.yellowtail\.tech: Permission denied/);
says("root with -k reaches every node", s.cmd("ansible all -u root -k -m ping", ["pw"]), /ansible4\.lab\.yellowtail\.tech \| SUCCESS[\s\S]*pong/);
s.write("adhoc", Q("Q2").steps.find(x => x.vim === "adhoc").text);
says("a script that is not executable", s.cmd("./adhoc"), /bash: \.\/adhoc: Permission denied/);
o = s.cmd("bash adhoc", ["pw", "pw", "pw", "pw"]);
says("bash adhoc runs the four commands", o, /CHANGED[\s\S]*CHANGED[\s\S]*CHANGED[\s\S]*CHANGED/); check("   and nothing fails", !/FAILED|UNREACHABLE/.test(o), o);
check("   and the script's own variables are filled in: $USER became automation, on every node", X.HOSTS.every(h => { const n = X.nodeOf(s.env, h); return !!n.users.automation && !n.users["$USER"] && !!n.dirs["/home/automation/.ssh"] && !!n.files["/etc/sudoers.d/automation"]; }));
s.cmd("su - automation"); s.cmd("cd plays");
says("automation now logs in with its key", s.cmd("ansible all -m ping"), /ansible1\.lab\.yellowtail\.tech \| SUCCESS/);
says("   and can become root", s.cmd("ansible all -b -a whoami"), /rc=0 >>\nroot/);
says("ssh with a command", s.cmd("ssh ansible2.lab.yellowtail.tech sudo whoami"), /^root$/);
full("task 2 done with bash adhoc", s, "Q2");

s = upTo(["Q1"]); s.as(); s.cmd("ssh-keygen -N '' -f /home/automation/.ssh/id_rsa -q"); s.cmd("exit"); s.cmd("cd /home/automation/plays");
s.cmd("ansible all -u root -k -m user -a 'name=automation'", ["pw"]);
s.cmd("ansible all -u root -k -m authorized_key -a \"user=automation key='{{ lookup('file', '/home/automation/.ssh/id_rsa.pub') }}'\"", ["pw"]);
s.cmd("su - automation"); s.cmd("cd plays");
says("become before the sudo rule exists", s.cmd("ansible all -b -m ping"), /Missing sudo password/);
s.write("t.yml", "---\n- name: T\n  hosts: all\n  become: true\n  tasks:\n    - name: P\n      ansible.builtin.ping:\n");
says("   and a playbook stops at Gathering Facts", s.cmd("ansible-playbook t.yml"), /Gathering Facts[\s\S]*Missing sudo password[\s\S]*failed=1/);
says("authorized_key for a user that does not exist", (s.cmd("exit"), s.cmd("cd /home/automation/plays"), s.cmd("ansible all -u root -k -m authorized_key -a \"user=nobodyhere key='ssh-rsa AAAA x'\"", ["pw"])), /Failed to lookup user nobodyhere/);
says("lineinfile on a sudoers.d file that is not there, without create", s.cmd("ansible all -u root -k -m lineinfile -a \"path=/etc/sudoers.d/automation line='automation ALL=(ALL) NOPASSWD: ALL'\"", ["pw"]), /does not exist !/);
s.cmd("ansible all -u root -k -m lineinfile -a \"path=/etc/sudoers.d/automation line='automation ALL=(ALL) NOPASSWD: ALL' create=yes\"", ["pw"]);
check("   with create=yes the rule is in place", X.HOSTS.every(h => X.nodeOf(s.env, h).sudo.automation));

s = upTo(["Q1", "Q2"]);
o = s.task(Q("Q3"), edit("motd.yml", t => t.replace("  become: true\n", "")));
says("task 3 without privilege escalation", o, /Permission denied: b'\/etc\/motd'[\s\S]*failed=1/);
says("   passes with -b on the command line", s.cmd("ansible-playbook motd.yml -b"), /failed=0/);
o = s.task(Q("Q14"));
// The answer creates the directory itself, so it runs before task 9; without that first task it must fail.
says("task 14 before the mount of task 9 creates the directory itself", o, /TASK \[create \/mnt\/mysql_backups directory\][^\n]*\nchanged: [\s\S]*failed=0/);
{ const s2 = session(); ["Q1", "Q2"].forEach(id => s2.task(Q(id)));
  says("   and fails there without its directory task", s2.task(Q("Q14"), st => { st[0].text = st[0].text.replace(/    - name: create \/mnt\/mysql_backups directory[\s\S]*?group: 'automation'\n/, ""); }), /Destination directory \/mnt\/mysql_backups does not exist/); }
o = s.task(Q("Q9"));
says("task 9 before the repository of task 8", o, /No package mysql-community-server available/);
s.task(Q("Q8")); o = s.task(Q("Q9"));
says("task 9 after task 8 runs clean on ansible4", o, /ansible4\.lab\.yellowtail\.tech\s+: ok=\d+\s+changed=\d+\s+unreachable=0\s+failed=0/);
o = s.task(Q("Q9"), edit("roles/sample-mysql/tasks/main.yml", t => t.replace("device: /dev/sdb\n", "device: /dev/sdc\n")));
says("task 9 on a disk that is not there", o, /Could not stat device \/dev\/sdc/);
o = s.task(Q("Q13"));
says("task 13: the message appears on the small node only", o, /TASK \[Display failed message[^\n]*\n(?:[^\n]*\n)*?fatal: \[ansible1\.lab\.yellowtail\.tech\]: FAILED! => {"changed": false, "msg": "Server memory less than 2048MB"}\n\.\.\.ignoring\nskipping: \[ansible2/);
says("task 13: swappiness is skipped on the small node and set on the others", o, /TASK \[Set vm\.swappiness[^\n]*\nskipping: \[ansible1\.[^\n]*\nchanged: \[ansible2\./);
says("task 13: the copied memory fact is displayed", o, /"memory_mb": "1771"/);
says("   and swappiness is skipped there", o, /TASK \[Set vm\.swappiness[^\n]*\nskipping: \[ansible1\.lab\.yellowtail\.tech\]\nchanged: \[ansible2/);
s.task(Q("Q5")); o = s.task(Q("Q6"));
check("task 6: alice and vincent on the web servers, sandy and patrick on the database host", ["ansible2", "ansible3"].every(h => { const u = X.nodeOf(s.env, h).users; return u.alice && u.vincent && !u.sandy && !u.patrick; }) && (() => { const u = X.nodeOf(s.env, "ansible4").users; return u.sandy && u.patrick && !u.alice; })(), o);
check("   each has the key from task 2 and the wheel group", (X.nodeOf(s.env, "ansible2").keys.alice || []).length === 1 && X.nodeOf(s.env, "ansible4").users.sandy.groups.indexOf("wheel") >= 0);
says("   without the vault password file the run stops", s.cmd("ansible-playbook users.yml"), /Attempting to decrypt but no vault secrets found/);
o = s.task(Q("Q11"));
says("task 11: the galaxy role runs, and its Debian task is skipped", o, /downloading role 'haproxy', owned by geerlingguy[\s\S]*TASK \[geerlingguy\.haproxy : Ensure HAProxy is enabled[^\n]*\nskipping: \[ansible1[\s\S]*RUNNING HANDLER \[geerlingguy\.haproxy : restart haproxy\]/);
s.as();
says("task 12 before the system roles are installed", (s.write("selinux.yml", Q("Q12").steps.find(x => x.vim === "selinux.yml").text), s.cmd("ansible-playbook selinux.yml")), /the role 'rhel-system-roles\.selinux' was not found/);
says("ansible-doc knows the cron module", s.cmd("ansible-doc cron"), /special_time/);
says("a web request to a managed node is marked as not simulated", s.cmd("curl http://ansible1.lab.yellowtail.tech/"), /^sim: /);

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
