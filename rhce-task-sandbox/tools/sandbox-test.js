// Checks for the task sandbox. Run: node rhce-task-sandbox/tools/sandbox-test.js
// The sandbox reuses the practice exam's engine (tasks, simulated shell, editor). This test
// confirms the copy has not drifted from the exam's, whose own suite
// (rhce-practice-exam/tools/grader-test.js) tests its behaviour, and that the sandbox's
// Content Security Policy still matches the scripts that ship.
const fs = require("fs"), crypto = require("crypto");
const lab = fs.readFileSync(__dirname + "/../index.html", "utf8");
const exam = fs.readFileSync(__dirname + "/../../rhce-practice-exam/index.html", "utf8");
const blocksOf = p => [...p.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map(m => m[1]);
const L = blocksOf(lab), E = blocksOf(exam);
let fail = 0;
const check = (label, ok, detail) => { if (!ok) fail++; console.log((ok ? "PASS " : "FAIL ") + label); if (!ok && detail) console.log("     " + detail); };
check("the YAML parser is the exam's", L[0] === E[0]);
const cut = (s, mark) => s.slice(0, s.indexOf(mark));
check("the engine and editor code are the exam's, byte for byte", cut(L[1], "// ===LAB UI===") === cut(E[1], "// ===EXAM UI==="), "rebuild the sandbox from the exam page");
check("the sandbox never grades in its interface code", !/gradeInto|submitCurrent|finishExam|EXAM_MS/.test(L[1].slice(L[1].indexOf("// ===LAB UI==="))));
check("the Jump in switch is in the top bar and is wired to the task list", /<button class="tbbtn" id="jumpbtn"/.test(lab) && /function jumpIn\(q\)/.test(L[1]) && /if \(store\.jump && i >= 0\) jumpIn\(QUESTIONS\[i\]\);/.test(L[1]));
const csp = (lab.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/) || [])[1] || "";
const scripts = [...lab.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
check("the page declares a policy that blocks everything by default", /default-src 'none'/.test(csp) && !/script-src[^;]*unsafe/.test(csp), csp);
scripts.forEach((sc, i) => check("script " + (i + 1) + " of " + scripts.length + " is allowed by its hash", csp.indexOf("'sha256-" + crypto.createHash("sha256").update(sc).digest("base64") + "'") >= 0, "a script changed after the policy was written"));
try { new Function(L[1]); check("the main script parses", true); } catch (e) { check("the main script parses", false, e.message); }
console.log(fail ? "\n" + fail + " CHECKS FAILED" : "\nALL CHECKS PASSED");
process.exit(fail ? 1 : 0);
