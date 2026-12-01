// Checks for the task sandbox. Run: node rhce-task-sandbox/tools/sandbox-test.js
// The sandbox reuses the practice exam's engine (tasks, simulated shell, editor). This test
// confirms the copy has not drifted from the exam's, whose own suite
// (rhce-practice-exam/tools/grader-test.js) tests its behaviour, and that the sandbox's
// Content Security Policy still matches the scripts that ship.
const fs = require("fs"), crypto = require("crypto"), vm = require("vm");
const lab = fs.readFileSync(__dirname + "/../index.html", "utf8");
const exam = fs.readFileSync(__dirname + "/../../rhce-practice-exam/index.html", "utf8");
const blocksOf = p => [...p.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map(m => m[1]);
const L = blocksOf(lab), E = blocksOf(exam);
let fail = 0;
const check = (label, ok, detail) => { if (!ok) fail++; console.log((ok ? "PASS " : "FAIL ") + label); if (!ok && detail) console.log("     " + detail); };
check("the YAML parser is the exam's", L[0] === E[0]);
const cut = (s, mark) => s.slice(0, s.indexOf(mark));
check("the engine and editor code are the exam's, byte for byte", cut(L[1], "// ===LAB UI===") === cut(E[1], "// ===EXAM UI==="), "rebuild the sandbox from the exam page");
check("the sandbox keeps no score: it grades only to see whether a task is in place and for Check my work", !/gradeInto|submitCurrent|finishExam|EXAM_MS/.test(L[1].slice(L[1].indexOf("// ===LAB UI==="))) && (L[1].slice(L[1].indexOf("// ===LAB UI===")).match(/gradeQuestion\(/g) || []).length === 2);
check("the Jump in switch is in the top bar and is wired to the task list", /<button class="tbbtn" id="jumpbtn"/.test(lab) && /function jumpIn\(q\)/.test(L[1]) && /if \(store\.jump && i >= 0\) jumpIn\(QUESTIONS\[i\]\);/.test(L[1]));
const csp = (lab.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/) || [])[1] || "";
const scripts = [...lab.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
check("the page declares a policy that blocks everything by default", /default-src 'none'/.test(csp) && !/script-src[^;]*unsafe/.test(csp), csp);
scripts.forEach((sc, i) => check("script " + (i + 1) + " of " + scripts.length + " is allowed by its hash", csp.indexOf("'sha256-" + crypto.createHash("sha256").update(sc).digest("base64") + "'") >= 0, "a script changed after the policy was written"));
try { new Function(L[1]); check("the main script parses", true); } catch (e) { check("the main script parses", false, e.message); }
// Check my work, driven through the page's own interface code against a stand-in for the browser.
{ const els = {}, saved = {};
  const el = () => ({ value: "", textContent: "", innerHTML: "", hidden: false, scrollTop: 0, scrollHeight: 0, style: {}, dataset: {}, title: "", className: "",
    classList: { add(){}, remove(){}, toggle(){} }, addEventListener(){}, appendChild(){}, focus(){}, scrollIntoView(){}, setSelectionRange(){},
    querySelector: () => null, querySelectorAll: () => [], getAttribute: () => null, getContext(){ throw new Error("no canvas"); } });
  const w = { console, document: { getElementById: id => els[id] || (els[id] = el()), createElement: el, addEventListener(){}, documentElement: el(), body: el() },
    localStorage: { getItem: k => (k in saved ? saved[k] : null), setItem: (k, v) => { saved[k] = String(v); } },
    setInterval: () => 0, setTimeout: () => 0, clearTimeout(){}, addEventListener(){}, getSelection: () => "", matchMedia: () => ({ matches: false }) };
  w.globalThis = w; w.self = w; w.window = w; vm.createContext(w);
  const run = code => vm.runInContext(code, w);
  let booted = true; try { run(L[0] + "\n" + L[1]); } catch (e) { booted = false; check("the page starts", false, e.stack); }
  if (booted) {
    const html = () => els.stage.innerHTML, n = run("QUESTIONS[0].checks.length");
    check("a task offers Check my work, and shows nothing until it is pressed", (run("goQuestion(0)"), /id='chkbtn'>Check my work</.test(html()) && !/reslist/.test(html())));
    check("   on an untouched system it lists every requirement of the task as not met", (run("checkWork(QUESTIONS[0])"), (html().match(/<li class='no'>/g) || []).length === n && !/<li class='ok'>/.test(html())));
    check("   once the task is done it lists every requirement as met", (run("applySteps(QUESTIONS[0]); checkWork(QUESTIONS[0])"), (html().match(/<li class='ok'>/g) || []).length === n && !/<li class='no'>/.test(html())));
    check("   the list goes away when another task is opened", (run("goQuestion(1)"), !/reslist/.test(html())));
    { const n = run("QUESTIONS.length"); let okPrev = true, okSelf = true, okThen = true, why = "";
      for (let i = 1; i < n; i++) {
        run("store = freshStore(); state.cur = -1; state.check = null; bootShell()"); run("goQuestion(" + i + "); completePrev(QUESTIONS[" + i + "])");
        const bad = run("QUESTIONS.slice(0, " + i + ").filter(t => t.id !== QUESTIONS[" + i + "].id && !QUESTIONS.some(v => v.id === t.id && isDone(v))).map(taskNo).join(' ')");
        if (bad) { okPrev = false; why += "from task " + run("taskNo(QUESTIONS[" + i + "])") + ": not complete: " + bad + "\n"; }
        if (run("isDone(QUESTIONS[" + i + "])")) okSelf = false;
        if (!run("applySteps(QUESTIONS[" + i + "]), isDone(QUESTIONS[" + i + "])")) { okThen = false; why += "task " + run("taskNo(QUESTIONS[" + i + "])") + " cannot be completed after its predecessors\n"; }
      }
      check("Complete previous tasks, from every task in turn, completes every task before it", okPrev, why);
      check("   it leaves the task itself for the user", okSelf);
      check("   and the task can then be worked to a full check", okThen, why);
      run("store = freshStore(); state.cur = -1; state.check = null; bootShell()"); run("goQuestion(1)");
      check("   the button is on every task but the first", /id='donebtn'>Complete previous tasks</.test(els.stage.innerHTML) && (run("goQuestion(0)"), !/donebtn/.test(els.stage.innerHTML))); }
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
console.log(fail ? "\n" + fail + " CHECKS FAILED" : "\nALL CHECKS PASSED");
process.exit(fail ? 1 : 0);
