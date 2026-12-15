const fs = require("fs");
const path = require("path");
const chldproc = require("child_process");
import { LexerWithPos } from "./Modules/Lexer";
import { parseWithPos } from "./Modules/Parser";
import { createScope, define } from "./Modules/Scope";
import { declare } from "./Modules/Declare";
import { validate, errors } from "./Modules/Validate";
import { IRGen, printIR } from "./Modules/IR";
import { renameShadowingLocals } from "./Modules/Shadow";
import { liftClosures, displayName } from "./Modules/Closure";
import { emitNASM } from "./Modules/Emitter";
import { copyProp, DCE, fold, cse, insertFrees } from "./Modules/Optimize";

const verbose = process.argv.includes("--verbose");
const irOnly = process.argv.includes("--ir");
const astOnly = process.argv.includes("--ast");
const asm = process.argv.includes("--asm");
const tokensOnly = process.argv.includes("--tokens");
// --check: report the errors (each as "Error: line:col: message") and exit 1, or exit 0, without
// writing any files; the language server runs this on save
const checkOnly = process.argv.includes("--check");
// --nolibc: link against runtime/nolibc.c (our own malloc, printf, syscalls, _start) instead of the C
// library, so the program depends on nothing but the kernel; the graphics module isn't available
const noLibc = process.argv.includes("--nolibc");
// --kernel: the program is an operating system kernel. Its entry point is kernel_main (called by your
// boot code), and it compiles to <output>.o plus <output>-runtime.o (nolibc.c built with -DL_KERNEL,
// and lrt.c) for you to link with your boot code and linker script
const kernelMode = process.argv.includes("--kernel");

const [inputFile, outputFile = "output"] = process.argv.slice(2).filter((a: string) => !a.startsWith("--"));

if (!inputFile) {
    console.error("Usage: node Main.js <source-file> [output-file] [--check] [--nolibc] [--kernel] [--ir] [--ast] [--asm] [--tokens] [--verbose]");
    process.exit(1);
}

// stdlib dir is sibling of dist/ (i.e. project root/stdlib)
const stdlibDir = path.resolve(__dirname, "../stdlib");

// Imports are pasted into the program where the `import` line is. Each line of the result
// remembers where it came from, so an error's line:col can be reported against the file the user
// is editing: a line from an imported file is reported at the import that brought it in.
type SourceLine = { text: string, file: string, line: number, rootLine: number };

// `@a/b` is a path from the main file's folder. If it isn't there, each folder above is tried in
// turn, so a file checked on its own (the editor checks the open file as if it were the main one,
// e.g. kernel/drivers/vga.l importing @lib/mem) still finds what a build from kernel.l would.
function atPathCandidates(rel: string): string[] {
    const out: string[] = [];
    for (let dir = srcDir; ; dir = path.dirname(dir)) {
        out.push(path.join(dir, `${rel}.l`));
        if (path.dirname(dir) === dir) return out;
    }
}

function resolveImports(src: string, file: string, rootLine: number | undefined, seen: Set<string>): SourceLine[] {
    const isRoot = rootLine === undefined;
    const fileDir = path.dirname(file);
    const out: SourceLine[] = [];
    src.split("\n").forEach((text, i) => {
        const at = rootLine ?? i + 1;
        const m = /^import\s+(@[a-zA-Z_][a-zA-Z0-9_]*(?:\/[a-zA-Z_][a-zA-Z0-9_]*)*|[a-zA-Z_][a-zA-Z0-9_]*)\s*;?\s*$/.exec(text);
        if (!m) {
            out.push({ text, file, line: i + 1, rootLine: at });
            return;
        }
        const name = m[1];
        // `@path/to/file` is a path from the main file's folder, whichever file the import is in;
        // a bare name is looked up next to the importing header, then in headers/ and stdlib/
        const candidates = name.startsWith("@")
            ? atPathCandidates(name.slice(1))
            : [...(isRoot ? [] : [path.join(fileDir, `${name}.l`)]),
                path.join(rootHeadersDir, `${name}.l`),
                path.join(stdlibDir, `${name}.l`)
            ];
        const resolved = candidates.find(c => fs.existsSync(c));
        if (!resolved) {
            const searched = name.startsWith("@") ? `${candidates[0]} and the folders above it` : candidates.join(", ");
            throw new Error(`${at}:1: Cannot find module '${name}' (searched ${searched})`);
        }

        const canonical = path.resolve(resolved);
        out.push({ text: "", file, line: i + 1, rootLine: at });   // the import line itself
        if (seen.has(canonical)) return;   // already included
        seen.add(canonical);
        // recursively resolve imports in the imported file
        out.push(...resolveImports(fs.readFileSync(canonical, "utf-8") as string, canonical, at, seen));
    });
    return out;
}

const inputPath = path.resolve(inputFile);
const srcDir = path.dirname(inputPath);
const rootHeadersDir = path.join(srcDir, "headers");
const rawSource = fs.readFileSync(inputFile, "utf-8") as string;
const seen = new Set<string>([inputPath]);

let sourceLines: SourceLine[] = [];
let source: string;
try {
    sourceLines = resolveImports(rawSource, inputPath, undefined, seen);
    source = sourceLines.map(l => l.text).join("\n");
    // stdlib/string.l comes in automatically when the program calls one of its functions (and
    // doesn't define one of the same name itself); it goes at the end so line numbers don't move
    const stringLib = path.join(stdlibDir, "string.l");
    const stringFns = ["str_split", "str_join", "str_trim", "str_replace", "strtofloat", "str_is_space"];
    const uses = stringFns.some(f => new RegExp(`\\b${f}\\s*\\(`).test(source));
    const defines = stringFns.some(f => new RegExp(`\\b(function|fn)\\s+${f}\\b`).test(source));
    if (uses && !defines && !seen.has(path.resolve(stringLib))) {
        seen.add(path.resolve(stringLib));
        const firstUse = sourceLines.find(l => stringFns.some(f => new RegExp(`\\b${f}\\s*\\(`).test(l.text)))!;
        const lib = resolveImports(fs.readFileSync(stringLib, "utf-8"), stringLib, firstUse.rootLine, seen);
        sourceLines.push({ ...firstUse, text: "" }, ...lib);
        source += "\n" + lib.map(l => l.text).join("\n");
    }
} catch (e: any) {
    console.error(`Error: ${e.message}`);
    process.exit(1);
}

// an error from a line of an imported file is reported at the import, naming the file and its line
function locate(msg: string): string {
    msg = displayName(msg);
    const m = /^(\d+):(\d+):\s*([\s\S]*)$/.exec(msg);
    const src = m && sourceLines[Number(m[1]) - 1];
    if (!m || !src) return msg;
    if (src.file === inputPath) return `${src.line}:${m[2]}: ${m[3]}`;
    return `${src.rootLine}:1: in ${path.relative(srcDir, src.file)} at ${src.line}:${m[2]}: ${m[3]}`;
}

function die(msg: string): never {
    console.error(`Error: ${locate(msg)}`);
    process.exit(1);
}

let tokens: ReturnType<typeof LexerWithPos>;
try {
    tokens = LexerWithPos(source);
} catch (e: any) {
    die(e.message);
}

let ast: ReturnType<typeof parseWithPos>;
try {
    ast = parseWithPos(tokens);
    // functions inside functions move to the top level, with the variables they use (Closure.ts)
    liftClosures(ast);
} catch (e: any) {
    die(e.message);
}

let foldedAst: typeof ast;
let optimizedAst: typeof ast;
try {
    foldedAst = fold(ast);
    optimizedAst = DCE(foldedAst);
} catch (e: any) {
    die(e.message);
}

const globalScope = createScope();
define(globalScope, { name: "print",           kind: "func", params: 1 });
define(globalScope, { name: "input",           kind: "func", params: 0, type: "int" });
define(globalScope, { name: "inputstr",        kind: "func", params: 0, type: "string" });
define(globalScope, { name: "len",             kind: "func", params: 1, type: "int" });
define(globalScope, { name: "printchar",       kind: "func", params: 1 });
define(globalScope, { name: "strtoint",        kind: "func", params: 1, type: "int" });
define(globalScope, { name: "inttostr",        kind: "func", params: 1, type: "string" });
define(globalScope, { name: "chartostr",       kind: "func", params: 1, type: "string" });
define(globalScope, { name: "floattostr",      kind: "func", params: 1, type: "string" });
define(globalScope, { name: "str_upper",       kind: "func", params: 1, type: "string" });
define(globalScope, { name: "str_lower",       kind: "func", params: 1, type: "string" });
define(globalScope, { name: "str_find",        kind: "func", params: 2, type: "int" });
define(globalScope, { name: "str_contains",    kind: "func", params: 2, type: "int" });
define(globalScope, { name: "print_string",    kind: "func", params: 1 });
define(globalScope, { name: "print_int",       kind: "func", params: 1 });
define(globalScope, { name: "ord",             kind: "func", params: 1 });
define(globalScope, { name: "chr",             kind: "func", params: 1 });
// port I/O (single in/out instructions)
define(globalScope, { name: "inb",             kind: "func", params: 1, type: "u8" });
define(globalScope, { name: "inw",             kind: "func", params: 1, type: "u16" });
define(globalScope, { name: "inl",             kind: "func", params: 1, type: "u32" });
define(globalScope, { name: "outb",            kind: "func", params: 2 });
define(globalScope, { name: "outw",            kind: "func", params: 2 });
define(globalScope, { name: "outl",            kind: "func", params: 2 });
// C runtime graphics functions (graphics.o)
define(globalScope, { name: "gfx_window_init",    kind: "func", params: 3 });
define(globalScope, { name: "gfx_should_close",   kind: "func", params: 0 });
define(globalScope, { name: "gfx_swap",           kind: "func", params: 0 });
define(globalScope, { name: "gfx_destroy",        kind: "func", params: 0 });
define(globalScope, { name: "gfx_key_down",       kind: "func", params: 1 });
define(globalScope, { name: "gfx_time",           kind: "func", params: 0 });
define(globalScope, { name: "gfx_log",            kind: "func", params: 1 });
define(globalScope, { name: "gfx_c_clear",        kind: "func", params: 1 });
define(globalScope, { name: "gfx_c_set_pixel",    kind: "func", params: 3 });
define(globalScope, { name: "gfx_c_hline",        kind: "func", params: 4 });
define(globalScope, { name: "gfx_c_vline",        kind: "func", params: 4 });
define(globalScope, { name: "gfx_c_line",         kind: "func", params: 5 });
define(globalScope, { name: "gfx_c_rect",         kind: "func", params: 5 });
define(globalScope, { name: "gfx_c_rect_border",  kind: "func", params: 5 });

try {
    declare(optimizedAst, globalScope);
} catch (e: any) {
    die(e.message);
}

try {
    validate(optimizedAst, globalScope);
} catch (e: any) {
    die(e.message);
}
// every type and memory-safety error is reported (syntax errors still stop at the first)
if (errors.length) {
    for (const msg of errors) console.error(`Error: ${locate(msg)}`);
    process.exit(1);
}

if (kernelMode) {
    // a kernel starts at kernel_main (your boot code calls it); main is for programs
    const fns = optimizedAst.children.filter(c => c.type === "Function");
    const mainFn = fns.find(f => f.value === "main");
    if (mainFn) die(`${mainFn.line}:${mainFn.col}: --kernel: a kernel's entry point is kernel_main, not main`);
    if (!fns.some(f => f.value === "kernel_main")) die("--kernel: a kernel needs a kernel_main function (your boot code calls it)");
} else if (!checkOnly && !optimizedAst.children.some(c => c.type === "Function" && c.value === "main")) {
    // (--check skips this: the editor checks library files, which have no main)
    die("No main() function: a program starts at main() { ... return 0; }");
}

// a local or parameter named like a global gets its own name (the emitter treats a global's name as the global)
renameShadowingLocals(optimizedAst);

let IR: ReturnType<typeof IRGen>;
try {
    IR = IRGen(optimizedAst);
} catch (e: any) {
    die(e.message);
}

const optimizedIR = cse(copyProp(IR));

const freedIR = insertFrees(optimizedIR);

if (tokensOnly) {
    console.error("=== Tokens ===");
    console.error(tokens);
}

if (astOnly) {
    console.error("=== AST ===");
    console.error(JSON.stringify(ast, null, 2));
    console.error("=== Folded AST ===");
    console.error(JSON.stringify(foldedAst, null, 2));
    console.error("=== Optimized AST ===");
    console.error(JSON.stringify(optimizedAst, null, 2));
}

if (irOnly) {
    console.error("=== IR ===");
    console.error(printIR(IR));
    console.error("=== Optimized IR ===");
    console.error(printIR(optimizedIR));
    console.error("=== Freed IR ===");
    console.error(printIR(freedIR));
}

if (verbose) {
    console.error("=== Tokens ===");
    console.error(tokens);
    console.error("=== AST ===");
    console.error(JSON.stringify(ast, null, 2));
    console.error("=== Folded AST ===");
    console.error(JSON.stringify(foldedAst, null, 2));
    console.error("=== Optimized AST ===");
    console.error(JSON.stringify(optimizedAst, null, 2));
    console.error("=== IR ===");
    console.error(printIR(IR));
    console.error("=== Optimized IR ===");
    console.error(printIR(optimizedIR));
    console.error("=== Freed IR ===");
    console.error(printIR(freedIR));
}



let nasm: string;
try {
    nasm = emitNASM(freedIR, { kernel: kernelMode });
} catch (e: any) {
    die(e.message);
}

if (checkOnly) process.exit(0);

fs.writeFileSync(`${outputFile}.asm`, nasm);
try {
    chldproc.execSync(`nasm -f elf64 ${outputFile}.asm -o ${outputFile}.o`, { stdio: "pipe" });
} catch (e: any) {
    die(`NASM error:\n${e.stderr?.toString() ?? e.message}`);
}
const runtimeDir = path.resolve(__dirname, "../Typescript/runtime");

// builds runtime/<name>.c into <object>.o when the object is missing or older than the source; it is
// written to a temporary file and renamed, so compilers running at the same time can't see half a file
function buildRuntime(name: string, object: string, flags: string): string {
    const c = path.join(runtimeDir, `${name}.c`);
    const o = path.join(runtimeDir, `${object}.o`);
    try {
        if (!fs.existsSync(o) || fs.statSync(o).mtimeMs < fs.statSync(c).mtimeMs) {
            const tmp = `${o}.${process.pid}.tmp`;
            chldproc.execSync(`gcc -c -O2 ${flags} ${c} -o ${tmp}`, { stdio: "pipe" });
            fs.renameSync(tmp, o);
        }
    } catch (e: any) {
        die(`Could not build the L runtime (${name}.c):\n${e.stderr?.toString() ?? e.message}`);
    }
    return o;
}

// a call into graphics.c (which needs GLFW and OpenGL, and so the C library)
const graphicsCall = /^\s*call\s+\$?(gfx_c_\w+|gfx_window_init|gfx_should_close|gfx_swap|gfx_destroy|gfx_key_down|gfx_time|gfx_log)\s*$/m;

if (kernelMode) {
    if (graphicsCall.test(nasm)) die("The graphics module needs the C library, so it can't be used in a kernel");
    // kernel code: no red zone (an interrupt would overwrite the space below rsp), any load address
    // (the large code model, so a higher-half kernel works), no unwind tables
    const flags = "-ffreestanding -fno-builtin -fno-stack-protector -fno-pie -mno-red-zone -mcmodel=large -fno-asynchronous-unwind-tables -DL_KERNEL";
    const lrtO = buildRuntime("lrt", "lrt-kernel", flags);
    const kernelRtO = buildRuntime("nolibc", "nolibc-kernel", flags);
    try {
        // one relocatable object with the runtime (and the few libgcc helpers gcc may call)
        const libgcc = chldproc.execSync("gcc -print-libgcc-file-name").toString().trim();
        chldproc.execSync(`ld -r ${lrtO} ${kernelRtO} ${libgcc} -o ${outputFile}-runtime.o`, { stdio: "pipe" });
    } catch (e: any) {
        die(`Could not build the kernel runtime:\n${e.stderr?.toString() ?? e.message}`);
    }
    if (asm) {
        console.error("=== NASM ===");
        console.error(nasm);
    }
    console.log(`Compiled kernel to ${outputFile}.o`);
    console.log(`Link it with ${outputFile}-runtime.o, your boot code and your linker script`);
    process.exit(0);
}

if (noLibc) {
    if (graphicsCall.test(nasm)) die("The graphics module needs the C library, so it can't be used with --nolibc");
    // No C library means no stack-protector canary (it's read through the fs register, which libc sets
    // up) and no builtins: gcc must not turn nolibc.c's own memset loop into a call to memset
    const flags = "-ffreestanding -fno-builtin -fno-stack-protector -fno-pie";
    const lrtO = buildRuntime("lrt", "lrt-nolibc", flags);   // arrays and maps, built separately from the libc version
    const noLibcO = buildRuntime("nolibc", "nolibc", flags);
    try {
        // libgcc supplies the few helpers gcc itself may call (it doesn't need the C library)
        chldproc.execSync(`gcc ${outputFile}.o ${lrtO} ${noLibcO} -o ${outputFile} -nostdlib -static -no-pie -lgcc`, { stdio: "pipe" });
    } catch (e: any) {
        die(`Linker error:\n${e.stderr?.toString() ?? e.message}`);
    }
} else {
    const lrtO = buildRuntime("lrt", "lrt", "");   // arrays and maps
    try {
        const graphicsO = path.join(runtimeDir, "graphics.o");
        chldproc.execSync(`gcc ${outputFile}.o ${graphicsO} ${lrtO} -o ${outputFile} -no-pie -lglfw -lGL`, { stdio: "pipe" });
    } catch (e: any) {
        die(`Linker error:\n${e.stderr?.toString() ?? e.message}`);
    }
}

if (asm) {
    console.error("=== NASM ===");
    console.error(nasm);
}

fs.rmSync(`${outputFile}.o`);
console.log(`Compiled successfully to ${outputFile}`);
console.log(`Run with: ./${outputFile}`);