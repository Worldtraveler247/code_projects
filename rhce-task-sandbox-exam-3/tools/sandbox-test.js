// Checks for this sandbox. Run: node rhce-task-sandbox-exam-3/tools/sandbox-test.js
// It loads the script blocks straight out of the published page, so it tests what ships:
// the model answer of every task is replayed through the simulated shell and must leave
// the task in place; each task must also stand on the tasks its "Set up" button builds;
// known mistakes must produce the error the real tool would print; and the page's
// Content Security Policy must match the scripts that ship.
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
check("the sandbox never grades in its interface code", !/gradeInto|submitCurrent|finishExam|EXAM_MS/.test(ui));
check("the Jump in switch is in the top bar and is wired to the task list", /<button class="tbbtn" id="jumpbtn"/.test(page) && /function jumpIn\(q\)/.test(ui) && /if \(store\.jump && i >= 0\) jumpIn\(QUESTIONS\[i\]\);/.test(ui));
check("there are 16 tasks, numbered 1 to 16", X.EXAM.length === 16 && X.EXAM.every((q, i) => q.id === "Q" + (i + 1)));

console.log("== model answers, replayed in order through the shell, must leave every task in place ==");
{ const s = session(); X.EXAM.forEach(q => { const o = s.task(q); full(q.id + " " + q.title, s, q.id); // Task 11 is the exception: its 1500 MiB attempt is meant to fail on one node and be rescued.
  if (q.id !== "Q11" && /fatal:|FAILED|UNREACHABLE|ERROR!|command not found/.test(o)) check(q.id + " runs without an error line", false, o); }); }

console.log("== an untouched system must have no task in place ==");
X.EXAM.forEach(q => { const g = X.gradeQuestion(q, X.newEnv()); check(q.id + " empty -> " + g.got + "/" + g.of, g.got < g.of); });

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
s.cmd("useradd sysadmin"); s.cmd("echo sysadmin | passwd --stdin sysadmin");
says("sudo before the sudoers rule exists", (s.cmd("su - sysadmin"), s.cmd("sudo dnf install -y ansible-core")), /sysadmin is not in the sudoers file/);
s.cmd("exit"); s.cmd("echo 'sysadmin ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/sysadmin"); s.cmd("su - sysadmin");
says("sudo once /etc/sudoers.d/sysadmin names the user", s.cmd("sudo dnf install -y ansible-core"), /Installed:\n  ansible-core/);
s.cmd("ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519");
check("ssh-keygen -t ed25519 writes ~/.ssh/id_ed25519", /^ssh-ed25519 /.test((s.env.fs[X.HOME + "/.ssh/id_ed25519.pub"] || {}).x || ""));
says("ssh-copy-id to an account that does not exist on the node", s.cmd("ssh-copy-id sysadmin@" + N1, ["sysadmin"]), /Permission denied/);
s.cmd("exit");
says("a wrong chain stops at the failing command on the node", s.cmd("ssh root@" + N1 + " \"useradd sysadmin && useradd sysadmin && echo never\"", ["pw"]), /already exists(?![\s\S]*never)/);
s.cmd("ssh root@" + N1 + " \"echo sysadmin | passwd --stdin sysadmin\"", ["pw"]);
s.cmd("su - sysadmin");
says("ssh-copy-id once the account has a password", s.cmd("ssh-copy-id sysadmin@" + N1, ["sysadmin"]), /Number of key\(s\) added: 1/);
says("the key now logs in, but sudo still asks for a password", s.cmd("ssh " + N1 + " 'sudo -n true && echo OK'"), /a password is required(?![\s\S]*OK)/);

s = upTo(["Q1"]); s.as();
says("after task 1 every node answers a ping", s.cmd("ansible all -m ping"), new RegExp(N4 + " \\| SUCCESS[\\s\\S]*pong"));
says("a module from a collection that task 4 has not installed yet", (s.write("t.yml", "---\n- name: T\n  hosts: all\n  become: true\n  tasks:\n    - name: F\n      ansible.posix.firewalld:\n        service: http\n        state: enabled\n"), s.cmd("ansible-playbook t.yml")), /couldn't resolve module\/action 'ansible\.posix\.firewalld'/);
o = s.task(Q("Q7"));
says("task 7 before the repositories of task 2", o, /No package nodejs available/);
says("repo.sh without -b is refused by the node", (s.write("repo.sh", Q("Q2").steps.find(x => x.vim === "repo.sh").text.replace(/ -b /g, " ")), s.cmd("bash repo.sh")), /Permission denied: '\/etc\/yum\.repos\.d\/BaseOS\.repo'/);
s.task(Q("Q2")); o = s.task(Q("Q7"));
says("task 7 after task 2 runs clean", o, /failed=0[\s\S]*failed=0[\s\S]*failed=0[\s\S]*failed=0/); check("   with no failure line", !/fatal:/.test(o), o);
says("the system role before its package is installed", (s.write("timesync.yml", Q("Q6").steps.find(x => x.vim === "timesync.yml").text), s.cmd("ansible-playbook timesync.yml")), /the role 'redhat\.rhel_system_roles\.timesync' was not found/);
s.task(Q("Q4")); o = s.task(Q("Q11"));
says("task 11: the volume group is missing on the fourth node", o, new RegExp("ok: \\[" + N4 + "\\] => {\\n    \"msg\": \"Volume group does not exist\""));
says("   the third node falls back to 800 MiB", o, new RegExp("fatal: \\[" + X.HOSTS[2] + "\\]: FAILED![^\\n]*insufficient free space[\\s\\S]*Could not create logical volume at that size[\\s\\S]*rescued=1"));
check("   and the volumes are 1500, 1500 and 800 MiB", [1500, 1500, 800].every((n, i) => X.nodeOf(s.env, X.HOSTS[i]).lvs["yellowtail/data"] === n));
s.task(Q("Q5")); s.task(Q("Q8")); o = s.task(Q("Q9"));
says("task 9: each role runs only on its own group", o, new RegExp("TASK \\[balancer : Ensure HAProxy is installed\\.\\] \\*+\\nchanged: \\[" + N4 + "\\]\\n[\\s\\S]*TASK \\[phpinfo : Ensure PHP is installed\\] \\*+\\nchanged: \\[" + X.HOSTS[1] + "\\]\\nchanged: \\[" + X.HOSTS[2] + "\\]\\n"));
says("   and the downloaded playbook as it comes does nothing useful yet", (s.cmd("wget http://10.1.10.121/roles.yml -O /tmp/roles.yml"), s.cmd("cat /tmp/roles.yml")), /IP-ADDRESS-OF-THE-FIRST-WEBSERVER:80/);
s.task(Q("Q3")); o = s.task(Q("Q14"));
check("task 14: developers on the development and testing nodes, the manager on the production nodes", (() => { const u = h => X.nodeOf(s.env, h).users; return u(N1).bob && u(N1).fred && !u(N1).sally && u(X.HOSTS[1]).bob && u(X.HOSTS[1]).sally && u(X.HOSTS[2]).sally && !u(X.HOSTS[2]).bob && !u(N4).bob && !u(N4).sally; })(), o);
says("task 10: the old password no longer opens the vault", (s.task(Q("Q10")), s.cmd("ansible-vault view sal.yml", ["insecure4sure"])), /Decryption failed/);

console.log(fail ? "\n" + fail + " of " + count + " CHECKS FAILED" : "\nALL " + count + " CHECKS PASSED");
process.exit(fail ? 1 : 0);
