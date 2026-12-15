// Functions inside functions (closures).
//
// A function written inside another one can use the outer function's variables, and keeps them
// alive after the outer function returns:
//
//     function makeCounter(): fn(): int {
//         var int count = 0;
//         function next(): int { count++; return count; }
//         return next;
//     }
//
// This pass runs right after parsing. Each inner function moves to the top level as
// `outer$inner`, after its outer function. The outer variables any inner function uses
// ("captured") are listed in `closures`. IR.ts keeps them in an environment on the heap instead
// of on the stack: the outer function makes it when it starts, and every inner function reads and
// writes the same slots, so they all see one variable.
//
// A function value is a pointer to {code, reference count, environment}. A top-level function's
// is static (a count of -1: never freed); using an inner function as a value makes a new one
// holding the environment, which lives until the last copy of the value is released.

import type { Node } from "./Parser";

export type ClosureInfo = {
    outer: string;                 // the function the environment belongs to
    slots: string[];               // captured variable names; slot i is at environment offset 32 + 8i
    types: Map<string, string>;    // their types (Validate.ts fills these in from the outer function)
    consts: Set<string>;
    inner: Set<string>;            // the lifted inner functions (outer$inner)
};

// outer function name -> its closure info (only outer functions with inner functions are listed)
export const closures = new Map<string, ClosureInfo>();
// lifted inner function name -> the outer function it came from
export const liftedFrom = new Map<string, string>();

// the types a closure can capture: values that are copied, plus strings and function values
// (the environment frees and releases those)
export function capturable(t: string | undefined): boolean {
    if (!t) return false;
    return ["int", "float", "bool", "char", "string"].includes(t) || /^[iu](8|16|32|64)$/.test(t) ||
        t.startsWith("ptr<") || t.startsWith("fn(");
}

// nodes whose `value` is the name of a variable being read or written (as in Shadow.ts)
const NAME_NODES = new Set([
    "Identifier", "Assign", "ArrayAssign", "ArrayAccess", "ArrayLen", "ArraySlice",
    "ArrayAccess2D", "ArrayAssign2D", "PostfixInc", "PostfixDec", "Call",
]);

function err(n: Node, msg: string): never {
    throw new Error(`${n.line ?? 0}:${n.col ?? 0}: ${msg}`);
}

// the variable a name node refers to: a call on a variable is written into the name (a.push)
function nameOf(n: Node): string {
    const v = n.value!;
    const dot = n.type === "Call" ? v.indexOf(".") : -1;
    return dot >= 0 ? v.slice(0, dot) : v;
}
function rename(n: Node, to: string) {
    const v = n.value!;
    const dot = n.type === "Call" ? v.indexOf(".") : -1;
    n.value = to + (dot >= 0 ? v.slice(dot) : "");
}

// every name a function declares: parameters, variables and for-in variables (L has no block
// scoping that a closure could tell apart)
function declaredNames(fn: Node): Set<string> {
    const names = new Set<string>();
    for (const p of fn.children) if (p.type === "Identifier") names.add(p.value!);
    (function walk(n: Node) {
        if (n.type === "Function" && n !== fn) return;
        if (n.type === "VarDecl" || n.type === "ForIn") names.add(n.value!);
        n.children.forEach(walk);
    })(fn.children[fn.children.length - 1]);
    return names;
}

// every name node in n, not going into inner functions
function nameNodes(n: Node, out: Node[] = []): Node[] {
    if (n.type === "Function") return out;
    if (NAME_NODES.has(n.type) && n.value !== undefined) out.push(n);
    n.children.forEach(c => nameNodes(c, out));
    return out;
}

// for-in and variable declarations whose name is `name` (renamed along with the uses)
function declNodes(n: Node, name: string, out: Node[] = []): Node[] {
    if (n.type === "Function") return out;
    if ((n.type === "VarDecl" || n.type === "ForIn") && n.value === name) out.push(n);
    n.children.forEach(c => declNodes(c, name, out));
    return out;
}

export function liftClosures(program: Node): Node {
    closures.clear();
    liftedFrom.clear();
    const globals = new Set(program.children.filter(c => c.type === "VarDecl").map(c => c.value!));
    const out: Node[] = [];

    for (const outer of program.children) {
        out.push(outer);
        if (outer.type === "StructDef") {
            (function noInner(n: Node) {
                if (n.type === "Function") err(n, `${n.value}: a function can't be written inside a method`);
                n.children.forEach(noInner);
            })(outer);
            continue;
        }
        if (outer.type !== "Function") continue;

        // take the inner functions out of the body, wherever they are in it
        const inner: Node[] = [];
        (function take(n: Node) {
            n.children = n.children.filter(c => {
                if (c.type === "Function") { inner.push(c); return false; }
                take(c);
                return true;
            });
        })(outer.children[outer.children.length - 1]);
        if (inner.length === 0) continue;
        if (outer.interrupt) err(inner[0], `${inner[0].value}: a function can't be written inside an interrupt fn`);

        const outerNames = declaredNames(outer);
        const innerNames = new Map<string, string>();   // inner name -> lifted name
        for (const f of inner) {
            if (innerNames.has(f.value!)) err(f, `Duplicate declaration: ${f.value}`);
            if (outerNames.has(f.value!)) err(f, `${f.value} is already a variable in ${outer.value}`);
            (function noDeeper(n: Node) {
                n.children.forEach(c => {
                    if (c.type === "Function") err(c, `${c.value}: functions can only be nested one level deep`);
                    noDeeper(c);
                });
            })(f.children[f.children.length - 1]);
            innerNames.set(f.value!, `${outer.value}$${f.value}`);
        }

        // what each inner function captures: outer names it uses but doesn't declare itself
        const slots: string[] = [];
        for (const f of inner) {
            const own = declaredNames(f);
            for (const n of nameNodes(f.children[f.children.length - 1])) {
                const name = nameOf(n);
                if (own.has(name) || !outerNames.has(name)) continue;
                if (!slots.includes(name)) slots.push(name);
            }
        }

        // a captured variable named like a global gets its own name, in the outer and inner
        // functions alike (Shadow.ts would only rename the outer function's)
        for (let i = 0; i < slots.length; i++) {
            const name = slots[i];
            if (!globals.has(name)) continue;
            const to = `${name}$c`;
            for (const fn of [outer, ...inner]) {
                const body = fn.children[fn.children.length - 1];
                for (const n of nameNodes(body)) if (nameOf(n) === name) rename(n, to);
                for (const d of declNodes(body, name)) d.value = to;
                for (const p of fn.children) if (p.type === "Identifier" && p.value === name) p.value = to;
            }
            slots[i] = to;
        }

        // calls and uses of the inner functions, from the outer function and from each other
        const lifted = new Set<string>();
        for (const fn of [outer, ...inner]) {
            const own = fn === outer ? outerNames : declaredNames(fn);
            for (const n of nameNodes(fn.children[fn.children.length - 1])) {
                const name = nameOf(n);
                if (!innerNames.has(name) || own.has(name)) continue;
                if (n.type === "Call" && name === "addr") continue;
                rename(n, innerNames.get(name)!);
            }
            // addr(inner) would be the code without its variables
            (function noAddr(n: Node) {
                if (n.type === "Function" && n !== fn) return;
                const target = n.type === "Call" && n.value === "addr" && n.children[0]?.type === "Identifier" ? n.children[0].value! : undefined;
                if (target && (innerNames.has(target) || [...innerNames.values()].includes(target))) {
                    err(n, `addr(${target}): an inner function can't be used as a raw address (it needs its variables)`);
                }
                n.children.forEach(noAddr);
            })(fn);
        }
        for (const f of inner) {
            f.value = innerNames.get(f.value!);
            lifted.add(f.value!);
            liftedFrom.set(f.value!, outer.value!);
            out.push(f);
        }
        closures.set(outer.value!, { outer: outer.value!, slots, types: new Map(), consts: new Set(), inner: lifted });
    }

    program.children = out;
    return program;
}

// error messages show an inner function by the name it was written with
export function displayName(text: string): string {
    return text.replace(/\b[A-Za-z_]\w*\$([A-Za-z_]\w*)\b/g, "$1").replace(/\b([A-Za-z_]\w*)\$c\b/g, "$1");
}
