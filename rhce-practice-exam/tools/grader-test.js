// Regression test for the practice exam. Run: node rhce-practice-exam/tools/grader-test.js
// It loads the script blocks straight out of the published page, so it tests what ships:
// the model answer of every question is replayed through the simulated shell and must
// score 100%; an untouched system must score 0; known mistakes must lose marks and must
// produce the error the real tool would print; other valid styles must still score 100%.
// The interface (sandbox mode, Check my work, Complete previous tasks, graded mode) is
// driven through the page's own code against a stand-in for the browser.
const fs = require("fs"), vm = require("vm");
const page = fs.readFileSync(__dirname + "/../index.html", "utf8");
const blocks = [...page.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map(m => m[1]);
const engine = blocks[1].slice(0, blocks[1].indexOf("// ===ENGINE-END===\n"));
const ctx = { console }; ctx.globalThis = ctx; ctx.self = ctx; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(blocks[0] + "\n" + engine + "\n;globalThis.__x={EXAM,gradeQuestion,newEnv,makeShell,P,PROJ,HOME};", ctx);
const X = ctx.__x;
let fail = 0, count = 0;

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
  s.text = rel => { const n = env.fs[X.P(rel)]; return n && !n.d ? n.x : null; };
  return s;
}
const key = q => q.id + (q.variant || "");
const Q = id => X.EXAM.find(q => key(q) === id);
const questions = v => X.EXAM.filter(q => !q.variant || q.variant === v);
// Replay every model answer in order. mut: { Qid: steps => steps } rewrites one question's steps.
function replay(v, mut){
  const s = session();
  questions(v || "A").forEach(q => { let steps = q.steps.map(x => Object.assign({}, x)); if (mut && mut[q.id]) steps = mut[q.id](steps) || steps; steps.forEach(s.run); });
  return s;
}
const edit = (file, fn) => steps => steps.map(st => st.vim === file ? Object.assign({}, st, { text: fn(st.text) }) : st);
function check(label, cond, detail){ count++; if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && detail) console.log("     " + String(detail).split("\n").join("\n     ")); }
function full(label, s, id){ const g = X.gradeQuestion(Q(id), s.env); check(label + " -> " + g.got + "/" + g.of, g.got === g.of, g.res.filter(r => !r.ok).map(r => "x " + r.msg).concat(g.notes).join("\n")); }
function miss(label, s, id, re){ const g = X.gradeQuestion(Q(id), s.env), m = g.res.filter(r => !r.ok).map(r => r.msg); check(label + " -> " + g.got + "/" + g.of, m.some(x => re.test(x)), "missed: " + JSON.stringify(m)); return g; }
function says(label, text, re){ check(label, re.test(text), "output was:\n" + text); }

console.log("== model answers, replayed through the shell, must score 100% ==");
["A", "B"].forEach(v => { const s = session(); questions(v).forEach(q => { q.steps.forEach(s.run); full(key(q) + " (exam variant " + v + ")", s, key(q)); }); });

console.log("== second answers (tasks 7, 8, 13 and 15), in place of the first, must score 100% too ==");
check("tasks 7, 8b, 13 and 15 each carry a second answer, and task 8b a third", X.EXAM.filter(q => q.alt).map(key).join() === "Q7,Q8B,Q13,Q15" && X.EXAM.filter(q => q.alt2).map(key).join() === "Q8B");
// Task 5 done from the collection of task 4 alone, without the package the task asks for.
const COLL5 = [{ vim: "timesync.yml", text: "---\n- name: Configure time synchronization\n  hosts: all\n  become: true\n  vars:\n    timesync_ntp_servers:\n      - hostname: 172.25.254.254\n        iburst: true\n  roles:\n    - redhat.rhel_system_roles.timesync\n" }, { sh: "ansible-navigator run timesync.yml -m stdout" }];
const EXAMPLE5 = "- hosts: \"{{ targets }}\"\n  vars:\n    timesync_ntp_servers:\n      - hostname: 2.pool.ntp.org\n        pool: yes\n        iburst: yes\n  roles:\n    - rhel-system-roles.timesync\n";
(() => {
  const s = session(), ran = {};
  questions("B").forEach(q => { const from = s.lines.length; (q.alt || q.steps).forEach(s.run); ran[q.id] = s.lines.slice(from).join("\n"); if (q.alt) full(key(q) + " second answer", s, key(q)); });
  says("   task 7, second answer: the block's tasks run under the role's name", ran.Q7, /TASK \[apache : Install packages\]/);
  says("   task 7, second answer: the handler fires", ran.Q7, /RUNNING HANDLER \[apache : Restart httpd\]/);
  check("   task 7, second answer: no failed host, no simulator notice", /PLAY RECAP/.test(ran.Q7) && !/failed=[1-9]|FAILED!|^sim:|ERROR!/m.test(ran.Q7), ran.Q7);
  (() => {
    const r = session(); let o = "";
    questions("B").forEach(q => { const from = r.lines.length; (q.alt2 || q.steps).forEach(r.run); if (q.alt2) { o = r.lines.slice(from).join("\n"); full(key(q) + " third answer", r, key(q)); } });
    says("   task 8b, third answer: the balancer role is included on serverd only", o, /TASK \[Include the balancer role\][^]*?skipping: \[servera\]/);
    check("   task 8b, third answer: no failed host, no simulator notice", /PLAY RECAP/.test(o) && !/failed=[1-9]|FAILED!|^sim:|ERROR!/m.test(o), o);
  })();
  (() => {
    const r = session(); let o = "";
    questions("B").forEach(q => { const from = r.lines.length; q.steps.forEach(r.run); if (q.id === "Q8") o = r.lines.slice(from).join("\n"); });
    says("   task 8b, first answer: the firewall port is opened on serverd only", o, /TASK \[Allow port 80\/tcp on the balancers\][^]*?skipping: \[servera\]/);
    says("   task 8b, first answer: the balancer role is included on serverd only", o, /TASK \[Apply the balancer role to the balancers\][^]*?skipping: \[servera\]/);
    check("   task 8b, first answer: no failed host, no simulator notice", /PLAY RECAP/.test(o) && !/failed=[1-9]|FAILED!|^sim:|ERROR!/m.test(o), o);
    const a = replay("A"); full("   task 8a's answer meets task 8a", a, "Q8A");
    miss("   task 8a's answer does not meet task 8b: it is two plays, neither on all hosts", a, "Q8B", /all hosts/);
    miss("   task 8a's answer does not meet task 8b: it has no back-end list", a, "Q8B", /haproxy_backend_servers/);
    full("   task 8b's answer also meets task 8a", r, "Q8A");
    const w = replay("B", { Q8: edit("roles.yml", t => t.replace("172.25.250.12", "172.25.250.21")) });
    miss("   task 8b with a wrong address for serverc", w, "Q8B", /haproxy_backend_servers/);
  })();
  check("   task 8b, second answer: no failed host, no simulator notice", /PLAY RECAP/.test(ran.Q8) && !/failed=[1-9]|FAILED!|^sim:|ERROR!/m.test(ran.Q8), ran.Q8);
  const first5 = (() => { const r = session(); let o = ""; questions("A").forEach(q => { const from = r.lines.length; q.steps.forEach(r.run); if (q.id === "Q5") o = r.lines.slice(from).join("\n"); }); return o; })();
  says("   task 5: the copied system role runs under its package name", first5, /TASK \[rhel-system-roles\.timesync : Generate chrony\.conf file\]/);
  says("   task 5: every node reads back the server line the role wrote", first5, /serverd \| CHANGED \| rc=0 >>\nserver 172\.25\.254\.254 iburst/);
  says("   task 5: chronyc sources lists that server", first5, /\^\* 172\.25\.254\.254/);
  check("   task 5: no line of that answer is a simulator notice or an error", !/^sim:|Permission denied|No such file|FAILED/m.test(first5), first5);
  says("   the looped group task creates both groups, so no account fails for a missing group", ran.Q15, /item=opsmgr/);
  check("   and that run has no failed host", /PLAY RECAP/.test(ran.Q15) && !/failed=[1-9]|FAILED!/.test(ran.Q15), ran.Q15);
  says("   the lab's exam server answers on the control node", s.cmd("curl http://10.1.10.121/hwreport.empty"), /^Inventory host name\nTotal memory in MB/);
  says("   a file it does not hold is a 404", s.cmd("curl http://10.1.10.121/nothing.txt"), /404/);
  (() => {
    const r = session(); X.EXAM.slice(0, 4).forEach(q => q.steps.forEach(r.run)); r.cmd("mkdir -p roles");
    says("   task 5: dnf install is refused to student", r.cmd("dnf install -y rhel-system-roles"), /superuser privileges/);
    says("   task 5: before the package is installed there is no role to copy", r.cmd("cp -r /usr/share/ansible/roles/rhel-system-roles.timesync/ roles"), /cannot stat/);
    says("   task 5: before the role runs, no node has a server line", r.cmd("ansible all -m command -a 'grep ^server /etc/chrony.conf'"), /servera \| FAILED \| rc=1/);
    r.cmd("su -", ["redhat"]);
    check("   task 5: su - is a root login shell in /root", r.sh.promptText() === "[root@control ~]# " && r.cmd("whoami") === "root");
    r.cmd("dnf install -y rhel-system-roles"); r.cmd("cp /usr/share/doc/rhel-system-roles/timesync/example-single-pool-playbook.yml /home/student/ansible/timesync.yml"); r.cmd("exit");
    check("   task 5: exit returns to student in the project directory", r.sh.promptText() === "[student@control ansible]$ ");
    says("   task 5: a file root copied and did not hand over is root's, so student cannot edit it", r.cmd("vim timesync.yml"), /Permission denied/);
    says("   task 5: and student cannot chown it", r.cmd("chown student:student timesync.yml"), /Operation not permitted/);
    r.cmd("su -", ["redhat"]); r.cmd("chown student:student /home/student/ansible/timesync.yml"); r.cmd("exit");
    check("   task 5: after chown as root, student can edit it", !/Permission denied/.test(r.write("timesync.yml", "- hosts: all\n")) && r.text("timesync.yml") === "- hosts: all\n");
  })();
  (() => {
    const cut = n => st => st.slice(0, st.findIndex(x => x.vim === "timesync.yml")).concat(n);
    let r = replay("A", { Q5: cut([{ sh: "ansible-playbook timesync.yml" }]) });
    check("   task 5: timesync.yml opens holding the package's example playbook, to the letter", r.text("timesync.yml") === EXAMPLE5, r.text("timesync.yml"));
    const g = X.gradeQuestion(Q("Q5"), r.env);
    check("   task 5: the example left unedited does not pass -> " + g.got + "/" + g.of, [/all managed hosts/, /as its time server/, /iburst/, /pool line/, /run to completion/].every(re => g.res.some(x => !x.ok && re.test(x.msg))), g.res.filter(x => x.ok).map(x => x.msg).join("\n"));
    r = replay("A", { Q5: cut([{ vim: "timesync.yml", text: EXAMPLE5.replace('"{{ targets }}"', "all\n  become: true").replace("2.pool.ntp.org", "172.25.254.254") }, { sh: "ansible-playbook timesync.yml" }]) });
    miss("Q5 the example's pool line left in", r, "Q5", /pool line of the example/);
  })();
  const np = replay("A", { Q5: () => COLL5 });
  miss("Q5 the collection role without the package the task asks for", np, "Q5", /rhel-system-roles package is installed/);
  const t = replay("A", { Q13: edit("hwreport.yml", x => x.replace("content.example.com/rh294", "10.1.10.122")) });
  miss("Q13 a download address that is neither server", t, "Q13", /downloaded by the playbook/);
  const u = replay("A", { Q15: edit("users.yml", x => x.split("item.name").join("item.login")) });
  miss("Q15 a key the list does not have", u, "Q15", /created from the list/);
})();

console.log("== an untouched system must score 0 ==");
X.EXAM.forEach(q => { const g = X.gradeQuestion(q, X.newEnv()); check(key(q) + " empty -> " + g.got + "/" + g.of, g.got === 0, g.res.filter(r => r.ok).map(r => "! " + r.msg).join("\n")); });

console.log("== mistakes must lose marks, and the terminal must say what the real tool says ==");
let s, o;
s = replay("A", { Q2: edit("yum.yml", t => t.replace("become: true", "Become: yes")) });
miss("Q2 capital-B Become", s, "Q2", /valid playbook/); miss("Q2 capital-B Become is never run", s, "Q2", /run to completion/);
says("   the run reports the bad play attribute", s.cmd("ansible-navigator run yum.yml -m stdout"), /ERROR! 'Become' is not a valid attribute for a Play[\s\S]*line 2, column 3/);
s = replay("A", { Q2: edit("yum.yml", t => t.replace("  become: true\n", "")) });
miss("Q2 no privilege escalation", s, "Q2", /privilege escalation/); miss("Q2 no privilege escalation: the run fails", s, "Q2", /run to completion/);
says("   the run reports permission denied and failed=1", s.cmd("ansible-playbook yum.yml"), /Permission denied[\s\S]*failed=1/);
says("   ... and passes once -b is given", s.cmd("ansible-playbook yum.yml -b"), /failed=0/); full("Q2 with become on the command line", s, "Q2");
s = replay("A", { Q2: edit("yum.yml", t => t.replace("    - name: Configure the AppStream", "   - name: Configure the AppStream")) });
o = miss("Q2 bad indentation", s, "Q2", /valid playbook/); check("   the grade carries a parse note", /does not parse as YAML/.test(o.notes.join(" ")), o.notes.join(" "));
says("   the run reports a YAML syntax error with its line", s.cmd("ansible-navigator run yum.yml -m stdout --syntax-check"), /Syntax Error while loading YAML[\s\S]*line 15/);
s = replay("A", { Q3: st => st.map(x => x.sh && /run packages/.test(x.sh) ? { sh: "cd .. && ansible-navigator run ansible/packages.yml -m stdout ; cd ansible" } : x) });
miss("Q3 run from outside the project directory", s, "Q3", /run to completion/);
says("   no ansible.cfg there, so no inventory", s.lines.join("\n"), /No inventory was parsed[\s\S]*skipping: no hosts matched/);
s = replay("A", { Q3: edit("packages.yml", t => t.replace(/      when: inventory_hostname in groups\['dev'\] or[^\n]*\n/, "")) });
miss("Q3 packages on every host", s, "Q3", /php is installed/);
s = replay("A", { Q3: st => st.concat([{ vim: "packages.yml", text: st.find(x => x.vim).text + "# edited after the run\n" }]) });
miss("Q3 edited after the run, not run again", s, "Q3", /run to completion/);
s = replay("A", { Q1: edit("inventory", t => t.replace("[dev]\nservera", "[dev]\nservrea")) });
miss("Q1 misspelt host", s, "Q1", /servera is the only member/);
says("   a run reports the host unreachable", s.cmd("ansible-navigator run issues.yml -m stdout"), /fatal: \[servrea\]: UNREACHABLE!/);
s = replay("A", { Q4: st => st.filter(x => !/collection install/.test(x.sh || "")) });
miss("Q4 collections never installed", s, "Q4", /installed under/); miss("Q9 then cannot run", s, "Q9A", /run to completion/); full("Q5 does not need them: its role comes from the package", s, "Q5");
says("   lvol cannot be resolved", s.cmd("ansible-navigator run lvm.yml -m stdout"), /couldn't resolve module\/action 'community.general.lvol'/);
s = replay("A", { Q4: st => st.filter(x => !/collection install/.test(x.sh || "")), Q5: () => COLL5 });
says("   with neither the collection nor the package, the system role is not found", s.cmd("ansible-navigator run timesync.yml -m stdout"), /the role 'redhat.rhel_system_roles.timesync' was not found/);
s = replay("A", { Q7: st => st.map(x => x.vim === "role.yml" ? Object.assign({}, x, { vim: "roles/role.yml" }) : x) });
miss("Q7 playbook saved in the wrong directory", s, "Q7", /role.yml is a valid playbook/);
says("   the run cannot find it", s.lines.join("\n"), /ERROR! the playbook: role.yml could not be found/);
s = replay("A", { Q7: edit("role.yml", t => t.replace("hosts: webservers", "hosts: all")) });
miss("Q7 role on all hosts", s, "Q7", /webservers group/);
s = replay("A", { Q7: edit("roles/apache/tasks/main.yml", t => t.replace("    src: index.html.j2", "    src: index.j2")) });
miss("Q7 wrong template name", s, "Q7", /renders index.html.j2/);
says("   the run cannot find the template", s.lines.join("\n"), /Could not find or access 'index.j2'/);
s = replay("A", { Q7: edit("roles/apache/tasks/main.yml", t => t.replace("    permanent: true", "    permanant: true")) });
says("Q7 misspelt module argument is rejected by the run", s.lines.join("\n"), /Unsupported parameters for \(ansible.posix.firewalld\) module: permanant/);
s = replay("A", { Q9: edit("lvm.yml", t => t.replace("msg: Could not create logical volume at that size", "msg: Could not create logical volume of that size")) });
miss("Q9 wrong wording of the size message", s, "Q9A", /exactly/);
s = replay("A", { Q9: edit("lvm.yml", t => t.replace(/      when: "'research' in ansible_facts\['lvm'\]\['vgs'\]"\n/, "")) });
says("Q9 unguarded block fails where the volume group is absent", s.lines.join("\n"), /fatal: \[serverd\]: FAILED! => .*Volume group research does not exist/);
s = replay("A", { Q10: edit("hosts.yml", t => t.replace("hosts: all", "hosts: dev")) });
miss("Q10 facts gathered from the dev hosts only", s, "Q10", /Facts are gathered/);
s = replay("A", { Q10: edit("hosts.j2", t => t.replace("{% endfor %}\n", "")) });
miss("Q10 unclosed for loop", s, "Q10", /loops over every host/);
says("   the run reports a template error", s.lines.join("\n"), /template error while templating string/);
s = replay("A", { Q10: edit("hosts.yml", t => t.replace("src: hosts.j2", "src: /home/kiosk/ansible/hosts.j2")) });
miss("Q10 template path from another machine", s, "Q10", /rendered to/);
says("   the run cannot find the template", s.lines.join("\n"), /Could not find or access '\/home\/kiosk\/ansible\/hosts.j2'/);
s = replay("A", { Q14: st => [{ vim: "secret.txt", text: "redhat123\n" }, { vim: "locker.yml", text: st[1].text }, { sh: "ansible-vault encrypt locker.yaml --vault-password-file=secret.txt" }] });
miss("Q14 encrypts locker.yaml, a file that does not exist", s, "Q14", /is encrypted/);
s = replay("A", { Q12: edit("webcontent.yml", t => t.replace('mode: "2775"', "mode: 2775")) });
miss("Q12 unquoted 2775", s, "Q12", /set group ID/);
s = replay("A", { Q13: edit("hwreport.yml", t => t.replace("rh294/hwreport.empty", "rh294/hwreport.missing")) });
miss("Q13 wrong download URL", s, "Q13", /downloaded by the playbook/);
says("   the run reports a 404", s.lines.join("\n"), /HTTP Error 404: Not Found/);
s = replay("A", { Q14: st => [st[0], { sh: "ansible-vault create locker.yml", input: ["redhat321", "redhat321"], text: st[1].text }] });
miss("Q14 vault created with a different, typed password", s, "Q14", /opens with the password/);
s = replay("A", { Q14: st => [st[0], { vim: "locker.yml", text: st[1].text }] });
miss("Q14 vault left in plain text", s, "Q14", /is encrypted/);
s = replay("A", { Q15: st => st.map(x => /run users/.test(x.sh || "") ? { sh: "ansible-navigator run users.yml -m stdout --ask-vault-pass", input: ["redhat123"] } : x) });
miss("Q15 vault password typed at a prompt", s, "Q15", /using the vault password file/);
s = replay("A", { Q15: st => st.map(x => /run users/.test(x.sh || "") ? { sh: "ansible-navigator run users.yml -m stdout" } : x) });
miss("Q15 no vault password supplied", s, "Q15", /using the vault password file/);
says("   the run cannot decrypt", s.lines.join("\n"), /ERROR! Attempting to decrypt but no vault secrets found/);
s = replay("A", { Q15: edit("users.yml", t => t.replace(/    - name: Ensure the devops group exists[\s\S]*?groups\['test'\]\n\n/, "")) });
miss("Q15 devops group never created", s, "Q15", /devops group exists/);
says("   the run fails on the missing group", s.lines.join("\n"), /Group devops does not exist/);
s = replay("A", { Q15: edit("users.yml", t => t.replace("        - item.job == 'manager'\n        - inventory_hostname in groups['prod']", "        - inventory_hostname in groups['prod'] and and item.job == 'manager'")) });
miss("Q15 'and and' in a condition", s, "Q15", /job description of manager are created/);
says("   the run reports the failed conditional", s.lines.join("\n"), /The conditional check .* failed/);
s = replay("A", { Q16: st => [st[0], { sh: "ansible-vault decrypt sal.yml", input: ["insecure4sure"] }] });
miss("Q16 vault left decrypted", s, "Q16", /still encrypted/);
s = replay("A", { Q16: st => [st[0], { sh: "ansible-vault rekey sal.yml", input: ["wrongpass"] }] });
miss("Q16 wrong current password", s, "Q16", /new password/);
says("   rekey refuses", s.lines.join("\n"), /ERROR! Decryption failed/);

console.log("== other valid styles must still score 100% ==");
s = replay("A", {
  Q1: edit("ansible.cfg", t => "[defaults]\ninventory = ./inventory\ncollections_path = ./collections\nroles_path = ./roles\nremote_user = ops\n\n[privilege_escalation]\nbecome = true\nbecome_method = sudo\n"),
  Q3: st => [{ vim: "packages.yml", text: "- name: packages\n  hosts: all\n  tasks:\n    - name: Install php and mariadb\n      yum:\n        name:\n          - php\n          - mariadb\n        state: latest\n      when: inventory_hostname in groups['dev'] or inventory_hostname in groups['test'] or inventory_hostname in groups['prod']\n    - name: Install Development Tools\n      yum:\n        name: \"@RPM Development tools\"\n        state: present\n      when: inventory_hostname in groups['dev']\n    - name: Update All\n      yum:\n        name: '*'\n        state: latest\n      when: \"'dev' in group_names\"\n" }, { sh: "ansible-playbook packages.yml --syntax-check && ansible-playbook packages.yml" }],
  Q4: st => st.map(x => /collection install/.test(x.sh || "") ? { sh: "ansible-galaxy collection install -r collections/requirements.yml" } : x),
  Q6: st => st.map(x => /role install/.test(x.sh || "") ? { sh: "ansible-galaxy install -r roles/requirements.yml" } : x),
  Q14: st => [{ sh: "echo redhat123 > secret.txt" }, { vim: "ansible.cfg", text: "[defaults]\ninventory = ./inventory\ncollections_path = ./collections\nroles_path = ./roles\nvault_password_file = ./secret.txt\nremote_user = ops\n\n[privilege_escalation]\nbecome = true\n" }, { vim: "locker.yml", text: "pw_developer: Imadev\npw_manager: Imamgr\n" }, { sh: "ansible-vault encrypt locker.yml" }],
  Q15: st => st.map(x => /run users/.test(x.sh || "") ? { sh: "ansible-playbook users.yml" } : (x.vim === "users.yml" ? Object.assign({}, x, { text: x.text.replace("      when:\n        - item.job == 'developer'\n        - inventory_hostname in groups['dev'] or inventory_hostname in groups['test']", "      when: (inventory_hostname in groups['dev'] and item.job == 'developer') or (inventory_hostname in groups['test'] and item.job == 'developer')").replace(/  become: true\n/, "") }) : (/^wget/.test(x.sh || "") ? { sh: "curl -O http://content.example.com/rh294/user_list.yml" } : x))),
  Q16: st => [st[0], { sh: "ansible-vault rekey sal.yml" }, { sh: "ansible-vault rekey sal.yml --ask-vault-pass", input: ["insecure4sure", "secure1234", "secure1234"] }]
});
says("Q16 with a vault file in ansible.cfg, a plain rekey tries that password and fails", s.lines.join("\n"), /ERROR! Decryption failed[^\n]*sal.yml/);
full("Q16 rekey with --ask-vault-pass alongside the configured vault file", s, "Q16");
full("Q1 relative paths, become and (later) a vault file in ansible.cfg", s, "Q1");
full("Q3 short module names, become from ansible.cfg, ansible-playbook chained with &&", s, "Q3");
full("Q4 no -p, relies on collections_path", s, "Q4");
full("Q6 'ansible-galaxy install' without -p", s, "Q6");
full("Q14 plain file encrypted afterwards, password from ansible.cfg", s, "Q14");
full("Q15 one-line when, curl -O, vault file from ansible.cfg, no become in the play", s, "Q15");
s = replay("B", {
  Q3: edit("packages.yml", t => "---\n- name: php and mariadb\n  hosts: dev,test,prod\n  become: yes\n  tasks:\n    - ansible.builtin.package:\n        name: \"{{ item }}\"\n        state: present\n      loop: [php, mariadb]\n- name: dev only\n  hosts: dev\n  become: yes\n  tasks:\n    - dnf:\n        name: \"@rpm-development-tools\"\n    - dnf:\n        name: \"*\"\n        state: latest\n"),
  Q7: st => [{ sh: "mkdir -p roles/apache/tasks roles/apache/templates roles/apache/vars roles/apache/handlers" },
    { vim: "roles/apache/tasks/main.yml", text: "---\n- name: install\n  yum:\n    name: \"{{ item }}\"\n    state: latest\n  loop: \"{{ packages }}\"\n- name: start\n  service:\n    name: \"{{ item }}\"\n    enabled: yes\n    state: started\n  loop: \"{{ services }}\"\n- name: firewall\n  ansible.posix.firewalld:\n    service: http\n    state: enabled\n    immediate: true\n    permanent: true\n- name: template\n  template:\n    dest: /var/www/html/index.html\n    src: index.html.j2\n  notify: restart httpd\n" },
    { vim: "roles/apache/templates/index.html.j2", text: "Welcome to {{ ansible_fqdn }} is on {{ ansible_default_ipv4.address }}\n" },
    { vim: "roles/apache/vars/main.yml", text: "---\npackages:\n  - httpd\n  - firewalld\nservices:\n  - httpd\n  - firewalld\n" },
    { vim: "roles/apache/handlers/main.yml", text: "---\n- name: restart httpd\n  service:\n    name: httpd\n    state: restarted\n" },
    { vim: "role.yml", text: "---\n- name: web tier\n  hosts: all\n  become: true\n  tasks:\n    - name: deploy role to the web servers\n      include_role:\n        name: apache\n      when: inventory_hostname in groups['webservers']\n" },
    { sh: "ansible-navigator run role.yml -m stdout" }],
  Q16: st => [{ sh: "curl -o sal.yml http://content.example.com/rh294/sal.yml && ansible-vault decrypt sal.yml", input: ["insecure4sure"] }, { sh: "ansible-vault encrypt sal.yml", input: ["secure1234", "secure1234"] }],
  Q8: edit("roles.yml", t => "---\n- name: deploy roles on specific host groups\n  hosts: all\n  become: true\n  tasks:\n    - name: deploy balancer role in balancers host group\n      include_role:\n        name: balancer\n      when: inventory_hostname in groups['balancers']\n- name: deploy roles on specific host groups\n  hosts: all\n  become: true\n  tasks:\n    - name: deploy phpinfo role to webservers group\n      include_role:\n        name: phpinfo\n      when: inventory_hostname in groups['webservers']\n"),
  Q11: edit("issues.yml", t => "- name: issues\n  hosts: all\n  become: true\n  tasks:\n    - copy:\n        dest: /etc/issue\n        content: |\n          {% if 'dev' in group_names %}Development{% elif 'test' in group_names %}Test{% elif 'prod' in group_names %}Production{% endif %}\n")
});
full("Q3 two plays targeted by hosts:", s, "Q3");
full("Q7 hand-made role: vars file, handler, include_role + when", s, "Q7");
says("   the handler runs for the hosts that changed", s.lines.join("\n"), /RUNNING HANDLER \[apache : restart httpd\]/);
full("Q11 single task with a Jinja conditional", s, "Q11");
full("Q8a two plays on all hosts with include_role and when", s, "Q8A");
full("Q9B still passes in that session", s, "Q9B");
full("Q16 curl -o, decrypt, then encrypt with the new password", s, "Q16");

console.log("== the shell behaves like a shell ==");
s = session();
s.cmd("cd ansible"); s.write("ansible.cfg", "[defaults]\nvault_password_file = ./nopass.txt\n"); s.write("p.yml", "- hosts: all\n  tasks:\n    - debug:\n        msg: hi\n");
says("a configured vault password file that does not exist stops every run", s.cmd("ansible-playbook p.yml"), /ERROR! The vault password file \/home\/student\/ansible\/nopass.txt was not found/);
s = session();
says("pwd starts in the home directory", s.cmd("pwd"), /^\/home\/student$/);
says("cd into a missing directory", s.cmd("cd nowhere"), /bash: cd: nowhere: No such file or directory/);
says("unknown command", s.cmd("ansibel --version"), /bash: ansibel: command not found/);
says("vim into a missing directory is refused", s.write("ansible/roles/x/tasks/main.yml", "x"), /E212/);
s.cmd("cd ansible && mkdir -p a/b && touch a/b/f.yml && echo hello > a/note.txt && cp -r a c && mv c/note.txt c/n2.txt && rm -r a");
says("mkdir, touch, echo >, cp -r, mv, rm -r", s.cmd("ls -R"), /c:\nb\/  n2\.txt\n\n\.\/c\/b:\nf\.yml/);
says("cat reads a file", s.cmd("cat c/n2.txt"), /^hello$/);
says("writing outside the home directory is refused", s.cmd("touch /etc/ansible/x"), /Permission denied/);
check("tab completion completes a unique path", s.sh.complete("cat c/n").line === "cat c/n2.txt ", s.sh.complete("cat c/n").line);
check("tab completion lists ambiguous commands", s.sh.complete("ansible-").list.length > 3, JSON.stringify(s.sh.complete("ansible-")));
says("a failed command stops an && chain", s.cmd("cd nowhere && echo reached"), /^bash: cd: nowhere: No such file or directory$/);
says("ansible --version shows that no project config is in use yet", s.cmd("ansible --version"), /config file = \/etc\/ansible\/ansible.cfg/);
says("ad hoc ping without an inventory matches nothing", s.cmd("ansible all -m ping"), /No inventory was parsed/);
says("ansible-doc documents a builtin module", s.cmd("ansible-doc file"), /> ANSIBLE\.BUILTIN\.FILE[\s\S]*= path[\s\S]*EXAMPLES:/);
says("ansible-doc cannot see a collection that is not installed", s.cmd("ansible-doc community.general.lvol"), /not found in/);
says("ansible.posix ships with the environment", s.cmd("ansible-navigator doc firewalld -m stdout"), /> ANSIBLE\.POSIX\.FIREWALLD/);
says("installing ansible-navigator needs sudo", s.cmd("dnf install ansible-navigator -y"), /superuser privileges/);
says("sudo dnf install ansible-navigator reports it installed", s.cmd("sudo dnf install ansible-navigator -y"), /already installed/);
says("podman login accepts the registry credentials", s.cmd("podman login utility.lab.example.com", ["admin", "redhat"]), /Login Succeeded!/);
s.cmd("mkdir roles"); s.cmd("ansible-galaxy init roles/apache");
says("ansible-galaxy init roles/apache builds the skeleton in place", s.cmd("tree roles/apache"), /tasks\n│   └── main\.yml[\s\S]*8 directories, 8 files/);
says("a 404 download fails", s.cmd("wget http://content.example.com/rh294/nothing.txt"), /404 Not Found/);
s = replay("A");
says("ansible-doc sees a collection once it is installed", s.cmd("ansible-doc -s lvol"), /vg:/);
says("ansible-navigator inventory --list prints the groups", s.cmd("ansible-navigator inventory -y --list -m stdout"), /"webservers": \{\s+"children": \[\s+"prod"/);
says("ad hoc ping reaches the web servers", s.cmd("ansible webservers -m ping"), /serverb \| SUCCESS[\s\S]*serverc \| SUCCESS/);
says("a second run of an unchanged playbook is idempotent", s.cmd("ansible-navigator run issues.yml -m stdout"), /servera\s+: ok=2\s+changed=0 /);
says("cat on a vault shows ciphertext, not the secret", s.cmd("cat locker.yml"), /^\$ANSIBLE_VAULT;1\.1;AES256\n[0-9a-f\n]+$/);
says("--check runs but is not recorded as a run", s.cmd("ansible-navigator run issues.yml -m stdout --check"), /PLAY RECAP/);
says("the installed role's README is there to read", s.cmd("cat collections/ansible_collections/redhat/rhel_system_roles/roles/timesync/README.md"), /timesync_ntp_servers/);
check("no line of any model run is a simulator notice", !replay("B").lines.some(l => /^sim:/.test(l)), replay("B").lines.filter(l => /^sim:/.test(l)).join("\n"));

console.log("== the Content Security Policy matches the scripts that ship ==");
const csp = (page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/) || [])[1] || "";
const scripts = [...page.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
check("the page declares a policy that blocks everything by default", /default-src 'none'/.test(csp) && !/script-src[^;]*unsafe/.test(csp), csp);
scripts.forEach((sc, i) => check("script " + (i + 1) + " of " + scripts.length + " is allowed by its hash", csp.indexOf("'sha256-" + require("crypto").createHash("sha256").update(sc).digest("base64") + "'") >= 0, "a script changed after the policy was written: rebuild the hashes in the meta tag"));
check("the policy comes before the first script", page.indexOf("Content-Security-Policy") < page.indexOf("<script"));

console.log("== sandbox mode and graded mode, driven through the page's own interface code against a stand-in for the browser ==");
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
    run("sh.feed('touch /home/student/sandbox-file')");
    run("setMode('graded')");
    check("the switch turns graded mode on and hides Jump in and Reset sandbox", run("store.mode") === "graded" && els.jumpbtn.hidden && els.resetall.hidden && /on$/.test(els.gradebtn.textContent));
    check("no task opens before the attempt is started", (run("goQuestion(3)"), run("state.cur")) === -1 && run("store.exam") === null);
    run("startExam()");
    check("a graded attempt draws one version of tasks 8 and 9, the same letter for both, and leaves the others out", run("examTasks().length") === 16 && /^[AB]$/.test(run("store.exam.variant")) && run("examTasks().filter(q => q.variant).map(taskNo).join()") === "8,9" && run("examTasks().filter(q => q.variant).every(q => q.variant === store.exam.variant)"));
    check("   Next and Previous step over the versions that were not drawn, and they cannot be opened", (() => { const outs = run("QUESTIONS.map((q, i) => inExam(q) ? -1 : i).filter(i => i >= 0)"), a = run("QUESTIONS.findIndex(q => q.id === 'Q7')"), b = run("QUESTIONS.findIndex(q => q.id === 'Q10')"); run("goQuestion(" + a + ")"); outs.forEach(o => run("goQuestion(" + o + ")")); const walk = []; for (let i = run("step(" + a + ", 1)"); i < b; i = run("step(" + i + ", 1)")) walk.push(i); const back = []; for (let i = run("step(" + b + ", -1)"); i > a; i = run("step(" + i + ", -1)")) back.push(i); return outs.length === 2 && run("state.cur") === a && walk.length === 2 && back.length === 2 && !walk.concat(back).some(i => outs.indexOf(i) >= 0); })());
    check("starting gives a bare system of its own and a full clock", run("store.exam.left") === 240 * 60000 && !run("!!fsIsFile(store.env, '/home/student/sandbox-file')") && blank() && !els.endbtn.hidden && els.timeleft.textContent === "4:00:00");
    check("Jump in does nothing in graded mode, even if it was left on", (run("store.jump = true; goQuestion(5)"), blank()) && run("state.cur") === 5);
    check("a task page in a running attempt offers no answer, no set-up and no check", (run("checkWork(QUESTIONS[5]); completePrev(QUESTIONS[5])"), blank()) && !/ansbtn|prepbtn|resetbtn|chkbtn|donebtn|answerbox|reslist/.test(els.stage.innerHTML) && /GRADED MODE/.test(els.stage.innerHTML));
    run("store.jump = false; QUESTIONS.forEach(q => applySteps(q))");
    run("setMode('sandbox')");
    check("switching back returns the sandbox as it was left, untouched by the attempt", run("store.mode") === "sandbox" && run("!!fsIsFile(store.env, '/home/student/sandbox-file')") && blank() && els.endbtn.hidden);
    check("   and the sandbox lists both versions of tasks 8 and 9 again", run("examTasks().length") === 18 && run("QUESTIONS.filter(q => q.variant).map(taskNo).join()") === "8a,8b,9a,9b");
    check("   and both systems are written to storage", (run("persistNow()"), (() => { const s = JSON.parse(saved[run("LS_KEY")]); return s.mode === "sandbox" && !!s.alt && !!s.alt.env.fs && !!s.exam && !s.exam.done; })()));
    run("setMode('graded')"); run("finishExam(false)");
    check("ending the attempt grades every task once: the model answers score 100", run("store.exam.done") === true && Math.abs(pct() - 100) < 1e-9 && run("examScore().full") === 16, String(pct()));
    check("   the result screen says PASS and lists every task", /class='verdict pass'/.test(els.stage.innerHTML) && (els.stage.innerHTML.match(/<tr data-i=/g) || []).length === 16);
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
console.log(fail ? ("\n" + fail + " of " + count + " CHECKS FAILED") : ("\nALL " + count + " CHECKS PASSED"));
process.exit(fail ? 1 : 0);
