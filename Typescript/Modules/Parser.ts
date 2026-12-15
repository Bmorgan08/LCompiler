import { Token, LexerWithPos } from "./Lexer";
import { Ltype } from "./Scope";

type NodeType =
    | "Program"
    | "Function"
    | "Block"
    | "Return"
    | "VarDecl"
    | "Call"
    | "Binary"
    | "Identifier"
    | "Number"
    | "Char"
    | "Assign"
    | "CompoundAssign"
    | "Unary"
    | "PostfixInc"
    | "PostfixDec"
    | "If"
    | "While"
    | "For"
    | "ForIn"
    | "Match"
    | "MatchArm"
    | "Break"
    | "Continue"
    | "String"
    | "ArrayLiteral"
    | "ArrayNew"
    | "ArrayAssign"
    | "ArrayAccess"
    | "ArrayLen"
    | "ArraySlice"
    | "StructDef"
    | "StructField"
    | "StructMethod"
    | "StructInstantiate"
    | "FieldAccess"
    | "FieldAssign"
    | "StructOverrides"
    | "This"
    | "ArrayAccess2D"
    | "ArrayAssign2D"
    | "IndexExpr"       // base[i] where base is any expression (d.tags[1], ps[i])
    | "IndexAssign"     // base[i] = v where base is any expression
    | "LenExpr"         // base.len() where base is any expression
    | "SliceExpr"       // base[a..b] where base is any expression
    | "MethodCall"      // base.method(args) where base is any expression
    | "CallExpr"        // callee(args) where callee is any expression holding a function value
                        // (pair.0(x), fs[i](x), this.callback(x)); value is the callee as written
    | "None"            // the `none` literal: an empty string/array/struct field
    | "MapLiteral"      // {} or { k1: v1, k2: v2 } — children are k1, v1, k2, v2, ...
    | "Tuple"
    | "TupleAccess"
    | "FuncRef"
    | "Lambda"
    | "AsmBlock"
    | "Cast"            // u8(x), int(x), ptr<u16>(x): varType is the target type
    | "SizeOf"          // sizeof(T): varType is T (Validate turns it into a Number)
    | "PtrLoad"         // made by Validate from p[i], p[i].f, p.f on a pointer: children [pointer, index]
    | "PtrStore"        // p[i] = v and friends: children [pointer, index, value]
    | "AddrOf"          // made by Validate from addr(x): value is a function or global name, or children [pointer, index]
    | "PackedStructDef" // packed struct S { var f: u16; ... }: fields laid out exactly, no header
    | "ExternFn";       // extern fn name(u64 a): u8; a function defined outside L (assembly or C)

export interface Node {
    type: NodeType;
    printBool?: boolean;   // print(b) of a bool: prints true / false (set by Validate.ts)
    value?: string;
    varType?: Ltype;
    children: Node[];
    parent?: string;
    isConst?: boolean;
    line?: number;
    col?: number;
    // filled in by Validate for IR.ts:
    ptr?: { scale: number, offset: number };   // pointer maths / PtrLoad / PtrStore: element size and field offset
    truncTo?: string;                           // a compound assignment or ++/-- on a sized variable wraps to this type
    unsigned?: boolean;                         // a comparison, division or shift on u64 values
    compound?: boolean;                         // the `a[i] + v` made from `a[i] += v` (wraps into a sized slot)
    interrupt?: boolean;                        // interrupt fn: called by the CPU through the IDT, not by L code
}

// the sized integer types: size in bytes and whether they are signed (int is a signed 8-byte integer)
export const SIZED_INTS: Record<string, { size: number, signed: boolean }> = {
    u8: { size: 1, signed: false }, u16: { size: 2, signed: false }, u32: { size: 4, signed: false }, u64: { size: 8, signed: false },
    i8: { size: 1, signed: true }, i16: { size: 2, signed: true }, i32: { size: 4, signed: true },
};
const BASIC_TYPES = ["int", "string", "bool", "float", "char", "void", "unknown", ...Object.keys(SIZED_INTS)];

function peek(t: Token[]): string { return t[0]?.value ?? ""; }
function peekTok(t: Token[]): Token | undefined { return t[0]; }
// the last token read, so running out of tokens can say where
let lastTok: Token | undefined;
function eat(t: Token[]): string { return eatTok(t).value; }
function eatTok(t: Token[]): Token {
    const tok = t.shift();
    if (!tok) err(`Unexpected end of file`, lastTok);
    lastTok = tok;
    return tok;
}

function pos(t: Token[]): { line: number; col: number } {
    return t[0] ? { line: t[0].line, col: t[0].col } : { line: 0, col: 0 };
}

function err(msg: string, tok?: Token): never {
    if (tok) throw new Error(`${tok.line}:${tok.col}: ${msg}`);
    throw new Error(msg);
}

function node(type: NodeType, tok: Token | undefined, extras: Partial<Node> = {}): Node {
    return { type, children: [], line: tok?.line, col: tok?.col, ...extras };
}

function parseExpression(tokens: Token[]): Node {
    // args of a call whose "(" has already been eaten
    function callArgs(): Node[] {
        const args: Node[] = [];
        while (peek(tokens) !== ")") {
            args.push(parseExpression(tokens));
            if (peek(tokens) === ",") eat(tokens);
        }
        eat(tokens);
        return args;
    }

    // .field, [i], [a..b], .len(), .0, .method() after any expression: d.tags[1], ps[i].x, f().n
    function postfix(base: Node): Node {
        while (true) {
            const p = peekTok(tokens);
            if (p?.value === "[") {
                eat(tokens);
                const index = parseExpression(tokens);
                if (peek(tokens) === "..") {
                    eat(tokens);
                    const end = parseExpression(tokens);
                    eat(tokens);
                    base = { type: "SliceExpr", children: [base, index, end], line: p.line, col: p.col };
                    continue;
                }
                eat(tokens);
                base = { type: "IndexExpr", children: [base, index], line: p.line, col: p.col };
            } else if (p?.value === "." && tokens[1] && /^[A-Za-z_\d]/.test(tokens[1].value)) {
                eat(tokens);
                const member = eat(tokens);
                if (/^\d+(\.\d+)?$/.test(member)) {
                    for (const idx of member.split(".")) {
                        base = { type: "TupleAccess", value: idx, children: [base], line: p.line, col: p.col };
                    }
                } else if (member === "len" && peek(tokens) === "(") {
                    eat(tokens);
                    eat(tokens);
                    base = { type: "LenExpr", children: [base], line: p.line, col: p.col };
                } else if (peek(tokens) === "(") {
                    eat(tokens);
                    base = { type: "MethodCall", value: member, children: [base, ...callArgs()], line: p.line, col: p.col };
                } else {
                    base = { type: "FieldAccess", value: member, children: [base], line: p.line, col: p.col };
                }
            } else if (p?.value === "(") {
                // a call through any expression: pair.0(4), fs[i](x), make(1)(2)
                eat(tokens);
                base = { type: "CallExpr", value: describeCallee(base), children: [base, ...callArgs()], line: p.line, col: p.col };
            } else {
                return base;
            }
        }
    }

    function primary(): Node {
        const base = primaryBase();
        // unary operators already applied postfix to their operand
        return base.type === "Unary" ? base : postfix(base);
    }

    function primaryBase(): Node {
        const tok = tokens.shift();
        if (!tok) throw new Error("Unexpected end of input");
        const t = tok.value;

        if (t === "this") {
            eat(tokens);
            const field = eat(tokens);
            if (peek(tokens) === "(") {
                eat(tokens);
                const args: Node[] = [];
                while (peek(tokens) !== ")") {
                    args.push(parseExpression(tokens));
                    if (peek(tokens) === ",") eat(tokens);
                }
                eat(tokens);
                return { type: "Call", value: `this.${field}`, children: args, line: tok.line, col: tok.col };
            }
            return { type: "FieldAccess", value: field, children: [{ type: "This", children: [], line: tok.line, col: tok.col }], line: tok.line, col: tok.col };
        }

        if (t === "[") {
            const elements: Node[] = [];
            while (peek(tokens) !== "]") {
                elements.push(parseExpression(tokens));
                if (peek(tokens) === ",") eat(tokens);
            }
            eat(tokens);
            return { type: "ArrayLiteral", children: elements, line: tok.line, col: tok.col };
        }

        if (t === "(") {
            const first = parseExpression(tokens);
            if (peek(tokens) === ",") {
                const elems: Node[] = [first];
                while (peek(tokens) === ",") {
                    eat(tokens);
                    elems.push(parseExpression(tokens));
                }
                eat(tokens);
                return { type: "Tuple", children: elems, line: tok.line, col: tok.col };
            }
            eat(tokens);
            return first;
        }

        if (t === "new") {
            const elem = eat(tokens);   // element type: int, float, string, char, or a struct name
            eat(tokens);
            const rows = parseExpression(tokens);
            eat(tokens);
            if (peek(tokens) === "[") {
                eat(tokens);
                const cols = parseExpression(tokens);
                eat(tokens);
                return { type: "ArrayNew", varType: `${elem}[][]` as any, children: [rows, cols], line: tok.line, col: tok.col };
            }
            return { type: "ArrayNew", varType: `${elem}[]` as any, children: [rows], line: tok.line, col: tok.col };
        }

        if (t === "true") return { type: "Number", value: "1", varType: "bool", children: [], line: tok.line, col: tok.col };

        // casts: u8(x), int(x), ptr<u16>(x)
        if ((t in SIZED_INTS || t === "int") && peek(tokens) === "(") {
            eat(tokens);
            const value = parseExpression(tokens);
            if (peek(tokens) !== ")") err(`Expected ')' after the value in ${t}(...)`, peekTok(tokens));
            eat(tokens);
            return { type: "Cast", varType: t, children: [value], line: tok.line, col: tok.col };
        }
        if (t === "ptr" && peek(tokens) === "<") {
            tokens.unshift(tok);
            const target = parseTypeAnnotation(tokens)!;
            if (peek(tokens) !== "(") err(`Expected '(' after ${target}: a pointer type is used as a cast, ${target}(address)`, peekTok(tokens));
            eat(tokens);
            const value = parseExpression(tokens);
            if (peek(tokens) !== ")") err(`Expected ')' after the value in ${target}(...)`, peekTok(tokens));
            eat(tokens);
            return { type: "Cast", varType: target, children: [value], line: tok.line, col: tok.col };
        }
        // sizeof(T): the size in bytes of a type (a packed struct, a sized integer, a pointer, ...)
        if (t === "sizeof" && peek(tokens) === "(") {
            eat(tokens);
            const target = parseTypeAnnotation(tokens);
            if (!target) err(`Expected a type in sizeof(...)`, peekTok(tokens));
            if (peek(tokens) !== ")") err(`Expected ')' after the type in sizeof(...)`, peekTok(tokens));
            eat(tokens);
            return { type: "SizeOf", varType: target, children: [], line: tok.line, col: tok.col };
        }
        if (t === "none") return { type: "None", children: [], line: tok.line, col: tok.col };

        // a map literal: {} or { key: value, ... }
        if (t === "{") {
            const entries: Node[] = [];
            while (peek(tokens) !== "}") {
                // a key is one primary (a literal or a name), so its ':' isn't read as part of it
                entries.push(primary());
                if (peek(tokens) !== ":") err(`Expected ':' after a map key`, peekTok(tokens));
                eat(tokens);
                entries.push(parseExpression(tokens));
                if (peek(tokens) === ",") eat(tokens);
            }
            eat(tokens);
            return { type: "MapLiteral", children: entries, line: tok.line, col: tok.col };
        }
        if (t === "false") return { type: "Number", value: "0", varType: "bool", children: [], line: tok.line, col: tok.col };

        if (t.startsWith("'") && t.endsWith("'") && t.length === 3) {
            return { type: "Char", value: t[1], children: [], line: tok.line, col: tok.col };
        }

        if (t.startsWith('"') && t.endsWith('"')) {
            return { type: "String", value: t.slice(1, -1), children: [], line: tok.line, col: tok.col };
        }

        if (/^\d+\.\d*$/.test(t) || /^\d*\.\d+$/.test(t)) {
            return { type: "Number", value: t, varType: "float", children: [], line: tok.line, col: tok.col };
        }

        if (/^\d+$/.test(t)) {
            return { type: "Number", value: t, children: [], line: tok.line, col: tok.col };
        }

        if (t === "-") {
            return { type: "Unary", value: "-", children: [primary()], line: tok.line, col: tok.col };
        }

        if (t === "!") {
            return { type: "Unary", value: "!", children: [primary()], line: tok.line, col: tok.col };
        }

        if (t === "~") {
            return { type: "Unary", value: "~", children: [primary()], line: tok.line, col: tok.col };
        }

        if (t === "++" || t === "--") {
            const operand = primary();
            return { type: "CompoundAssign", value: t === "++" ? "+=" : "-=", children: [operand, { type: "Number", value: "1", children: [] }], line: tok.line, col: tok.col };
        }

        if (/[a-zA-Z_]/.test(t)) {
            if (peek(tokens) === "{") {
                eat(tokens);
                const fields: Node[] = [];
                while (peek(tokens) !== "}") {
                    const fieldName = eat(tokens);
                    eat(tokens);
                    const val = parseExpression(tokens);
                    fields.push({ type: "StructField", value: fieldName, children: [val] });
                    if (peek(tokens) === ",") eat(tokens);
                }
                eat(tokens);
                return { type: "StructInstantiate", value: t, children: fields, line: tok.line, col: tok.col };
            }

            if (peek(tokens) === "(") {
                eat(tokens);
                const args: Node[] = [];
                while (peek(tokens) !== ")") {
                    args.push(parseExpression(tokens));
                    if (peek(tokens) === ",") eat(tokens);
                }
                eat(tokens);
                return { type: "Call", value: t, children: args, line: tok.line, col: tok.col };
            }

            if (peek(tokens) === ".") {
                // t.0, and t.1.0 (which the lexer reads as t . 1.0)
                if (/^\d+(\.\d+)?$/.test(tokens[1]?.value ?? "")) {
                    eat(tokens);
                    let base: Node = { type: "Identifier", value: t, children: [], line: tok.line, col: tok.col };
                    for (const idx of eat(tokens).split(".")) {
                        base = { type: "TupleAccess", value: idx, children: [base], line: tok.line, col: tok.col };
                    }
                    return base;
                }
                eat(tokens);
                const member = eat(tokens);
                if (member === "len") {
                    eat(tokens);
                    eat(tokens);
                    return { type: "ArrayLen", value: t, children: [], line: tok.line, col: tok.col };
                }
                if (peek(tokens) === "(") {
                    eat(tokens);
                    const args: Node[] = [];
                    while (peek(tokens) !== ")") {
                        args.push(parseExpression(tokens));
                        if (peek(tokens) === ",") eat(tokens);
                    }
                    eat(tokens);
                    return { type: "Call", value: `${t}.${member}`, children: args, line: tok.line, col: tok.col };
                }
                return { type: "FieldAccess", value: member, children: [{ type: "Identifier", value: t, children: [], line: tok.line, col: tok.col }], line: tok.line, col: tok.col };
            }

            if (peek(tokens) === "[") {
                eat(tokens);
                const index = parseExpression(tokens);
                if (peek(tokens) === "..") {
                    eat(tokens);
                    const end = parseExpression(tokens);
                    eat(tokens);
                    return { type: "ArraySlice", value: t, children: [index, end], line: tok.line, col: tok.col };
                }
                eat(tokens);
                if (peek(tokens) === "[") {
                    eat(tokens);
                    const index2 = parseExpression(tokens);
                    eat(tokens);
                    return { type: "ArrayAccess2D", value: t, children: [index, index2], line: tok.line, col: tok.col } as any;
                }
                return { type: "ArrayAccess", value: t, children: [index], line: tok.line, col: tok.col };
            }

            if (peek(tokens) === "++" || peek(tokens) === "--") {
                const op = eat(tokens);
                const nodeType = op === "++" ? "PostfixInc" : "PostfixDec";
                return { type: nodeType, value: t, children: [], line: tok.line, col: tok.col };
            }

            return { type: "Identifier", value: t, children: [], line: tok.line, col: tok.col };
        }

        err(`Unexpected token '${t}'`, tok);
    }

    function assignment(): Node {
        const left = primary();

        const compOps = COMPOUND_OPS;
        if (compOps.includes(peek(tokens))) {
            const op = eat(tokens);
            const right = binary(primary());
            if (left.type !== "Identifier") err("Invalid compound assignment target");
            return { type: "CompoundAssign", value: op, children: [left, right], line: left.line, col: left.col };
        }

        if (peek(tokens) === "=") {
            eat(tokens);
            const right = binary(primary());
            if (left.type !== "Identifier") err("Invalid assignment target");
            return { type: "Assign", value: left.value, children: [right], line: left.line, col: left.col };
        }

        return left;
    }

    function binary(left: Node, min = 0): Node {
        // C's precedence: || && | ^ & (== !=) (< <= > >=) (<< >>) (+ -) (* / %)
        const prec: Record<string, number> = {
            "||": 1, "&&": 2, "|": 3, "^": 4, "&": 5,
            "==": 6, "!=": 6, "<": 7, ">": 7, "<=": 7, ">=": 7,
            "<<": 8, ">>": 8,
            "+": 9, "-": 9,
            "*": 10, "/": 10, "%": 10,
        };

        while (true) {
            const op = peek(tokens);
            if (!op || !(op in prec) || prec[op] < min) break;
            eat(tokens);
            let right = primary();
            while (true) {
                const next = peek(tokens);
                if (!next || !(next in prec) || prec[next] <= prec[op]) break;
                right = binary(right, prec[next]);
            }
            left = { type: "Binary", value: op, children: [left, right], line: left.line, col: left.col };
        }
        return left;
    }

    return binary(assignment());
}

const COMPOUND_OPS = ["+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>="];

// the '>' closing a type. The lexer reads '>>' as one token (a shift), so in ptr<ptr<u8>> the
// first '>' of it closes the inner type and the second is left for the outer one
function eatTypeClose(tokens: Token[], what: string) {
    if (peek(tokens) === ">>") { tokens[0] = { ...tokens[0], value: ">", col: tokens[0].col + 1 }; return; }
    if (peek(tokens) !== ">") err(`Expected '>' after ${what}`, peekTok(tokens));
    eat(tokens);
}

// an optional [] after a type: u8[], ptr<u8>[]
function arraySuffix(tokens: Token[], t: string): string {
    if (peek(tokens) === "[" && tokens[1]?.value === "]") { eat(tokens); eat(tokens); return t + "[]"; }
    return t;
}

function parseTypeAnnotation(tokens: Token[]): Ltype | undefined {
    const next = peek(tokens);
    // a pointer type: ptr<u16>, ptr<IdtEntry>, ptr<ptr<u8>>
    if (next === "ptr" && tokens[1]?.value === "<") {
        eat(tokens);
        eat(tokens);
        const target = parseTypeAnnotation(tokens);
        if (!target) err(`Expected a type in ptr<...>`, peekTok(tokens));
        eatTypeClose(tokens, "a pointer's element type");
        return arraySuffix(tokens, `ptr<${target}>`) as Ltype;
    }
    // a map type: map<string, int>
    if (next === "map" && tokens[1]?.value === "<") {
        eat(tokens);
        eat(tokens);
        const key = parseTypeAnnotation(tokens);
        if (!key) err(`Expected a key type in map<...>`, peekTok(tokens));
        if (peek(tokens) !== ",") err(`Expected ',' between a map's key and value types`, peekTok(tokens));
        eat(tokens);
        const value = parseTypeAnnotation(tokens);
        if (!value) err(`Expected a value type in map<...>`, peekTok(tokens));
        eatTypeClose(tokens, "a map's value type");
        let t = `map<${key},${value}>`;
        if (peek(tokens) === "[" && (tokens[1]?.value as string) === "]") { eat(tokens); eat(tokens); t += "[]"; }
        return t as Ltype;
    }
    // a function type: fn(int, float): int
    if (next === "fn" && tokens[1]?.value === "(") {
        eat(tokens);
        eat(tokens);
        const params: string[] = [];
        while (peek(tokens) !== ")") {
            const t = parseTypeAnnotation(tokens);
            if (!t) err(`Expected a type in a function type, got '${peek(tokens)}'`, peekTok(tokens));
            params.push(t);
            if (peek(tokens) === ",") eat(tokens);
        }
        eat(tokens);
        let ret = "unknown";
        if (peek(tokens) === ":") {
            eat(tokens);
            const r = parseTypeAnnotation(tokens);
            if (!r) err(`Expected a return type after ':'`, peekTok(tokens));
            ret = r;
        }
        return `fn(${params.join(",")}):${ret}` as Ltype;
    }
    // a tuple type: (string, int), (int, (string, char)), (string, int)[]
    if (next === "(") {
        eat(tokens);
        const elems: string[] = [];
        while (peek(tokens) !== ")") {
            const t = parseTypeAnnotation(tokens);
            if (!t) err(`Expected a type in a tuple type, got '${peek(tokens)}'`, peekTok(tokens));
            elems.push(t);
            if (peek(tokens) === ",") eat(tokens);
        }
        eat(tokens);
        const hasArray = peek(tokens) === "[" && tokens[1]?.value === "]";
        // (fn(int): int)[] is an array of functions; (fn(int): int) alone is just the function type
        if (elems.length === 1 && elems[0].startsWith("fn(")) {
            if (!hasArray) return elems[0] as Ltype;
            eat(tokens); eat(tokens);
            return `(${elems[0]})[]` as Ltype;
        }
        let t = `(${elems.join(",")})`;
        if (hasArray) { eat(tokens); eat(tokens); t += "[]"; }
        return t as Ltype;
    }
    if (BASIC_TYPES.includes(next)) {
        eat(tokens);
        if (peek(tokens) === "[") {
            eat(tokens);
            eat(tokens);
            if (peek(tokens) === "[") {
                eat(tokens);
                eat(tokens);
                return (next + "[][]") as Ltype;
            }
            return (next + "[]") as Ltype;
        }
        return next as Ltype;
    }
    if (next && /^[A-Z]/.test(next)) {
        eat(tokens);
        if (peek(tokens) === "[" && tokens[1]?.value === "]") {
            eat(tokens);
            eat(tokens);
            return (next + "[]") as Ltype;
        }
        return next as Ltype;
    }
    return undefined;
}

// how a called expression reads in an error message: pair.0, fs[...], make(...)
function describeCallee(n: Node): string {
    switch (n.type) {
        case "Identifier": return n.value!;
        case "This": return "this";
        case "FieldAccess": case "TupleAccess": return `${describeCallee(n.children[0])}.${n.value}`;
        case "IndexExpr": return `${describeCallee(n.children[0])}[...]`;
        case "ArrayAccess": return `${n.value}[...]`;
        case "Call": case "CallExpr": case "MethodCall": return `${n.type === "MethodCall" ? describeCallee(n.children[0]) + "." : ""}${n.type === "CallExpr" ? describeCallee(n.children[0]) : n.value}(...)`;
        default: return "expression";
    }
}

// x.f(args) where f is a struct field holding a function (and no struct has a method f) calls
// the field's value: rewrite it to CallExpr(FieldAccess(x, f), args)
function rewriteFieldCalls(program: Node) {
    const methods = new Set<string>(), fnFields = new Set<string>();
    for (const c of program.children) {
        if (c.type !== "StructDef") continue;
        (function walk(n: Node) {
            if (n.type === "StructMethod") methods.add(n.value!);
            if (n.type === "StructField" && String(n.varType ?? "").startsWith("fn(")) fnFields.add(n.value!);
            if (n.type === "StructDef" || n.type === "StructOverrides") n.children.forEach(walk);
        })(c);
    }
    const isFieldCall = (name: string) => fnFields.has(name) && !methods.has(name);
    if (![...fnFields].some(isFieldCall)) return;
    (function walk(n: Node) {
        n.children.forEach(walk);
        let recv: Node | undefined, field: string | undefined, args: Node[] = [];
        if (n.type === "Call" && n.value!.includes(".")) {
            const [obj, f] = n.value!.split(".");
            if (!isFieldCall(f)) return;
            recv = obj === "this" ? { type: "This", children: [], line: n.line, col: n.col } : { type: "Identifier", value: obj, children: [], line: n.line, col: n.col };
            field = f; args = n.children;
        } else if (n.type === "MethodCall" && isFieldCall(n.value!)) {
            recv = n.children[0]; field = n.value!; args = n.children.slice(1);
        } else {
            return;
        }
        const callee: Node = { type: "FieldAccess", value: field, children: [recv], line: n.line, col: n.col };
        n.type = "CallExpr";
        n.value = describeCallee(callee);
        n.children = [callee, ...args];
    })(program);
}

// a declaration's type and name, either way round: `int x` or `x: int` (var, let, const and
// struct fields). The type is undefined when there is none (`var x = 5;`).
function parseDeclHead(tokens: Token[], what: string): { name: string, varType?: Ltype } {
    if (tokens[1]?.value === ":") {
        const nameTok = eatTok(tokens);
        eat(tokens);
        const varType = parseTypeAnnotation(tokens);
        if (!varType) err(`Expected a type after '${nameTok.value}:', got '${peek(tokens) || "end of file"}'`, peekTok(tokens) ?? nameTok);
        return { name: nameTok.value, varType };
    }
    const varType = parseTypeAnnotation(tokens);
    const nameTok = peekTok(tokens);
    if (!nameTok || !/^[A-Za-z_]\w*$/.test(nameTok.value)) err(`Expected a ${what} name, got '${nameTok?.value ?? "end of file"}'`, nameTok ?? lastTok);
    eat(tokens);
    return { name: nameTok.value, varType };
}

export function parse(rawTokens: string[]): Node {
    const tokens: Token[] = rawTokens.map(v => ({ value: v, line: 0, col: 0 }));
    return parseTokens(tokens);
}

export function parseWithPos(tokens: Token[]): Node {
    return parseTokens(tokens);
}

// an expression that must use up all of its tokens: anything left over is an error instead of
// being dropped (`var int x = 5 7;`, or a missing ';' that pulled the next line into this one)
function parseWhole(toks: Token[]): Node {
    const rest = [...toks];
    let result: Node;
    try {
        result = parseExpression(rest);
    } catch (e: any) {
        // an error with no position of its own ("Unexpected end of input"): report where the expression starts
        if (toks.length && !/^\d+:\d+:/.test(e.message)) err(`${e.message} in '${toks.map(t => t.value).join(" ")}'`, toks[0]);
        throw e;
    }
    if (rest.length) {
        const extra = rest[0];
        const prev = toks[toks.length - rest.length - 1];
        // `u8 status = ...` / `for (int i = 0; ...)`: a type where a declaration was meant
        if (toks.length - rest.length === 1 && (BASIC_TYPES.includes(prev.value) || prev.value === "ptr"))
            err(`A declaration starts with 'var': var ${prev.value} ${extra.value} ...`, prev);
        if (prev && extra.line > prev.line) err(`Expected ';' after '${prev.value}'`, prev);
        err(`Unexpected '${extra.value}'`, extra);
    }
    return result;
}

function parseTokens(tokens: Token[]): Node {
    const program: Node = { type: "Program", children: [] };

    // the tokens between the '(' after `word` (if, while, match) and its matching ')', both eaten
    function bracketed(word: string): Token[] {
        const open = peekTok(tokens);
        if (open?.value !== "(") err(`Expected '(' after '${word}'`, open);
        eat(tokens);
        const out: Token[] = [];
        let depth = 1;
        while (true) {
            const tok = tokens.shift();
            if (!tok) err(`Expected ')' to close the '(' after '${word}'`, open);
            if (tok.value === "(") depth++;
            else if (tok.value === ")") { depth--; if (depth === 0) break; }
            out.push(tok);
        }
        if (out.length === 0) err(`Expected a condition after '${word}'`, open);
        return out;
    }

    // `if (x = 0)` assigns instead of comparing: almost always a mistake
    function checkCondition(cond: Node | null, word: string) {
        if (cond && (cond.type === "Assign" || cond.type === "CompoundAssign")) {
            err(`'=' in ${word === "if" ? "an" : "a"} ${word} condition assigns a value; to compare, use '=='`, cond as any);
        }
    }

    // the tokens of a statement up to its ';' (which is eaten). A '}', ')' or ']' that closes
    // something the statement didn't open, or the end of the file, means the ';' is missing.
    function untilSemicolon(): Token[] {
        const out: Token[] = [];
        let depth = 0;
        while (peek(tokens) !== ";" || depth > 0) {
            const t = peekTok(tokens);
            if (t && t.value === ";" && depth > 0) {
                // only a for header has ';' inside brackets
                const hint = out.length > 1 && /^[a-zA-Z_]/.test(out[0].value) && out[1].value === "("
                    ? ` ('${out[0].value} (...; ...)' looks like a loop: did you mean 'for'?)` : "";
                err(`Expected ')' before ';'${hint}`, out.length > 1 && hint ? out[0] : t);
            }
            if (!t || (depth === 0 && (t.value === "}" || t.value === ")" || t.value === "]"))) {
                const last = out[out.length - 1];
                err(last ? `Expected ';' after '${last.value}'` : `Expected ';'`, last ?? t);
            }
            if (t.value === "(" || t.value === "[" || t.value === "{") depth++;
            if (t.value === ")" || t.value === "]" || t.value === "}") depth--;
            out.push(eatTok(tokens));
        }
        eat(tokens);
        return out;
    }

    function assignTo(target: Node, value: Node, tok: Token): Node {
        const at = { line: tok.line, col: tok.col };
        switch (target.type) {
            case "Identifier":
                return { type: "Assign", value: target.value, children: [value], ...at };
            case "ArrayAccess":
                return { type: "ArrayAssign", value: target.value, children: [target.children[0], value], ...at };
            case "ArrayAccess2D" as any:
                return { type: "ArrayAssign2D" as any, value: target.value, children: [target.children[0], target.children[1], value], ...at };
            case "IndexExpr":
                return { type: "IndexAssign", children: [target.children[0], target.children[1], value], ...at };
            case "FieldAccess":
                return { type: "FieldAssign", value: target.value, children: [target.children[0], value], ...at };
            default:
                err(`Invalid assignment target`, tok);
        }
    }

    function parseStatement(): Node {
        const t = peek(tokens);
        const tok = peekTok(tokens);

        // a function inside a function (Closure.ts lifts it out and gives it the variables it uses)
        if ((t === "function" || t === "fn") && /^[A-Za-z_]\w*$/.test(tokens[1]?.value ?? "") && tokens[2]?.value === "(") {
            eat(tokens);
            const name = eat(tokens);
            eat(tokens);
            const params = parseFunctionParams();
            eat(tokens);
            const returnType = parseReturnType();
            eat(tokens);
            const body = parseBlockBody();
            eat(tokens);
            return { type: "Function", value: name, varType: returnType, children: [...params, body], line: tok?.line, col: tok?.col };
        }

        if (t === "if") { eat(tokens); return parseIf(); }
        if (t === "while") { eat(tokens); return parseWhile(); }
        if (t === "for") { eat(tokens); return parseFor(); }
        if (t === "match") { eat(tokens); return parseMatch(); }
        if (t === "asm") {
            const atok = eatTok(tokens);
            eat(tokens);
            const rawTok = eatTok(tokens);
            eat(tokens);
            const raw = rawTok.value.slice("__asm__:".length);
            return { type: "AsmBlock", value: raw, children: [], line: atok.line, col: atok.col };
        }

        if (t === "break") {
            const btok = eatTok(tokens);
            eat(tokens);
            return { type: "Break", children: [], line: btok.line, col: btok.col };
        }
        if (t === "continue") {
            const ctok = eatTok(tokens);
            eat(tokens);
            return { type: "Continue", children: [], line: ctok.line, col: ctok.col };
        }

        if (t === "return") {
            const rtok = eatTok(tokens);
            const exprTokens = untilSemicolon();
            // `return;` on its own returns 0, like reaching the end of the function
            const value: Node = exprTokens.length ? parseWhole(exprTokens) : { type: "Number", value: "0", children: [], line: rtok.line, col: rtok.col };
            return { type: "Return", children: [value], line: rtok.line, col: rtok.col };
        }

        if (t === "var" || t === "let" || t === "const") {
            const vtok = eatTok(tokens);
            const { name, varType } = parseDeclHead(tokens, "variable");
            if (peek(tokens) !== "=") err(`Expected '=' and a value after ${name}, got '${peek(tokens) || "end of file"}'`, peekTok(tokens) ?? vtok);
            eat(tokens);
            const exprTokens = untilSemicolon();
            if (!exprTokens.length) err(`Expected a value after '=' for ${name}`, vtok);
            return { type: "VarDecl", value: name, varType, isConst: t === "const", children: [parseWhole(exprTokens)], line: vtok.line, col: vtok.col };
        }

        const exprTokens = untilSemicolon();

        // an assignment: the target is parsed as an ordinary expression and turned into the
        // matching assignment node (x = v, a[i] = v, m[i][j] = v, p.f = v, ps[i].f = v, d.tags[i] = v)
        const topLevel = (i: number) => {
            let depth = 0;
            for (let k = 0; k < i; k++) {
                const v = exprTokens[k].value;
                if (v === "(" || v === "[" || v === "{") depth++;
                if (v === ")" || v === "]" || v === "}") depth--;
            }
            return depth === 0;
        };
        const eqIdx = exprTokens.findIndex((t, i) => t.value === "=" && topLevel(i));
        if (eqIdx > 0) {
            const target = parseWhole(exprTokens.slice(0, eqIdx));
            if (eqIdx === exprTokens.length - 1) err(`Expected a value after '='`, exprTokens[eqIdx]);
            const value = parseWhole(exprTokens.slice(eqIdx + 1));
            return assignTo(target, value, exprTokens[0]);
        }

        const compIdx = exprTokens.findIndex((t, i) => COMPOUND_OPS.includes(t.value) && topLevel(i));
        if (compIdx > 1) {
            // a[i] += v and p.f += v become a[i] = a[i] + v (the target is parsed twice)
            const op = exprTokens[compIdx].value;
            const target = parseWhole(exprTokens.slice(0, compIdx));
            const current = parseWhole(exprTokens.slice(0, compIdx));
            const rhs = parseWhole(exprTokens.slice(compIdx + 1));
            const value: Node = { type: "Binary", value: op.slice(0, -1), children: [current, rhs], line: exprTokens[0].line, col: exprTokens[0].col, compound: true };
            return assignTo(target, value, exprTokens[0]);
        }

        const compOpIdx = exprTokens.findIndex(t => COMPOUND_OPS.includes(t.value));
        if (compOpIdx === 1) {
            const name = exprTokens[0].value;
            const op = exprTokens[compOpIdx].value;
            const rhs = exprTokens.slice(compOpIdx + 1);
            return {
                type: "CompoundAssign", value: op,
                children: [{ type: "Identifier", value: name, children: [] }, parseWhole(rhs)],
                line: exprTokens[0].line, col: exprTokens[0].col
            };
        }

        // p.f++, a[i]--: p.f = p.f + 1 (the target is parsed twice, as for p.f += 1)
        const lastOp = exprTokens[exprTokens.length - 1]?.value;
        if (exprTokens.length > 2 && (lastOp === "++" || lastOp === "--")) {
            const targetToks = exprTokens.slice(0, -1);
            const target = parseWhole(targetToks);
            const one: Node = { type: "Number", value: "1", children: [] };
            const value: Node = { type: "Binary", value: lastOp[0], children: [parseWhole(targetToks), one], line: exprTokens[0].line, col: exprTokens[0].col, compound: true };
            return assignTo(target, value, exprTokens[0]);
        }

        if (exprTokens.length === 2 && (exprTokens[1].value === "++" || exprTokens[1].value === "--")) {
            const name = exprTokens[0].value;
            const op = exprTokens[1].value === "++" ? "+=" : "-=";
            return {
                type: "CompoundAssign", value: op,
                children: [
                    { type: "Identifier", value: name, children: [] },
                    { type: "Number", value: "1", children: [] }
                ],
                line: exprTokens[0].line, col: exprTokens[0].col
            };
        }

        return parseWhole(exprTokens);
    }

    function parseWhile(): Node {
        const wtok = peekTok(tokens);
        const condTokens = bracketed("while");
        const cond = parseWhole(condTokens);
        checkCondition(cond, "while");
        eat(tokens);
        const body = parseBlockBody();
        eat(tokens);
        return { type: "While", children: [cond, body], line: wtok?.line, col: wtok?.col };
    }

    function parseFor(): Node {
        const ftok = peekTok(tokens);
        if (ftok?.value !== "(") err("Expected '(' after 'for'", ftok);
        eat(tokens);

        const saved = [...tokens];
        const firstTok = tokens[0]?.value;
        const secondTok = tokens[1]?.value;
        if (firstTok && /^[a-zA-Z_]/.test(firstTok) && secondTok === "in") {
            const varName = eat(tokens);
            eat(tokens);
            // the source runs to the ')' that closes the for, so calls like str_split(s, ",") fit
            const iterTokens: Token[] = [];
            let depth = 0;
            while (!(peek(tokens) === ")" && depth === 0)) {
                const t = eatTok(tokens)!;
                if (t.value === "(") depth++;
                if (t.value === ")") depth--;
                iterTokens.push(t);
            }
            eat(tokens);
            eat(tokens);
            const body = parseBlockBody();
            eat(tokens);
            return {
                type: "ForIn",
                value: varName,
                children: [parseWhole(iterTokens), body],
                line: ftok?.line, col: ftok?.col
            };
        }

        const initTokens = untilSemicolon();
        let init: Node | null = null;
        if (initTokens.length) {
            if (initTokens[0].value === "var" || initTokens[0].value === "let" || initTokens[0].value === "const") {
                const rest = initTokens.slice(1);
                const varType = parseTypeAnnotation(rest);
                const name = rest.shift()!.value;
                rest.shift();   // =
                const exprTokens = rest;
                init = { type: "VarDecl", value: name, varType, isConst: initTokens[0].value === "const", children: [parseWhole(exprTokens)] };
            } else {
                init = parseWhole(initTokens);
            }
        }

        const condTokens = untilSemicolon();

        const updateTokens: Token[] = [];
        while (peek(tokens) !== "{") {
            if (!tokens.length) err("Expected '{' after for (...)", ftok);
            updateTokens.push(eatTok(tokens)!);
        }
        if (updateTokens[updateTokens.length - 1]?.value === ")") updateTokens.pop();   // the for's own ')'

        eat(tokens);
        const body = parseBlockBody();
        eat(tokens);

        const cond = condTokens.length ? parseWhole(condTokens) : null;
        checkCondition(cond, "for");
        const update = updateTokens.length ? parseWhole(updateTokens) : null;

        const forNode: Node = { type: "For", children: [], line: ftok?.line, col: ftok?.col };
        if (init) forNode.children.push(init);
        if (cond) forNode.children.push(cond);
        if (update) forNode.children.push(update);
        forNode.children.push(body);
        return forNode;
    }

    function parseMatch(): Node {
        const mtok = peekTok(tokens);
        const subjTokens = bracketed("match");
        const subject = parseWhole(subjTokens);
        checkCondition(subject, "match");
        eat(tokens);
        const arms: Node[] = [];
        while (peek(tokens) !== "}") {
            if (peek(tokens) === "_") {
                eat(tokens);
                eat(tokens);
                eat(tokens);
                const body = parseBlockBody();
                eat(tokens);
                arms.push({ type: "MatchArm", value: "_", children: [body] });
            } else {
                const patternTokens: Token[] = [];
                while (peek(tokens) !== "=>" && peek(tokens) !== "}") patternTokens.push(eatTok(tokens)!);
                eat(tokens);
                eat(tokens);
                const body = parseBlockBody();
                eat(tokens);
                const pattern = parseWhole(patternTokens);
                arms.push({ type: "MatchArm", children: [pattern, body] });
            }
        }
        eat(tokens);
        return { type: "Match", children: [subject, ...arms], line: mtok?.line, col: mtok?.col };
    }

    function parseStruct(): Node {
        const name = eat(tokens);
        let parent: string | undefined;
        if (peek(tokens) === "extends") { eat(tokens); parent = eat(tokens); }
        eat(tokens);

        const fields: Node[] = [];
        const methods: Node[] = [];
        const overrides: Node[] = [];

        while (peek(tokens) !== "}") {
            const t = peek(tokens);
            if (t === "overrides") {
                eat(tokens);
                eat(tokens);
                while (peek(tokens) !== "}") overrides.push(parseStructMethod());
                eat(tokens);
                continue;
            }
            if (t === "fn") { methods.push(parseStructMethod()); continue; }

            // a field: var name: type; or var type name; with an optional default (var tags: int[] = [];)
            const ftok = eatTok(tokens);
            const mut = ftok.value;
            if (mut !== "var" && mut !== "let" && mut !== "const") {
                err(`Expected a field (var name: type;), a method (fn name() { ... }) or '}' in struct ${name}, got '${mut}'`, ftok);
            }
            const { name: fieldName, varType: fieldType } = parseDeclHead(tokens, "field");
            if (!fieldType) err(`Field ${fieldName} needs a type: var ${fieldName}: int;`, ftok);
            let defaultTokens: Token[] = [];
            if (peek(tokens) === "=") {
                eat(tokens);
                defaultTokens = untilSemicolon();
                if (!defaultTokens.length) err(`Expected a default value after '=' for field ${fieldName}`, ftok);
            } else if (peek(tokens) === ";") {
                eat(tokens);
            } else {
                err(`Expected ';' after field ${fieldName}, got '${peek(tokens) || "end of file"}'`, peekTok(tokens) ?? ftok);
            }
            const f: Node = { type: "StructField", value: fieldName, varType: fieldType, children: defaultTokens.length ? [parseWhole(defaultTokens)] : [], line: ftok.line, col: ftok.col };
            if (mut === "const") f.isConst = true;
            fields.push(f);
        }
        eat(tokens);
        return { type: "StructDef", value: name, parent, children: [...fields, ...methods, ...overrides] };
    }

    function parseStructMethod(): Node {
        eat(tokens);
        const name = eat(tokens);
        eat(tokens);

        const params = parseFunctionParams();
        eat(tokens);
        const returnType = parseReturnType();
        eat(tokens);
        const body = parseBlockBody();
        eat(tokens);
        return { type: "StructMethod", value: name, varType: returnType, children: [...params, body] };
    }

    function parseIf(): Node {
        const condTokens = bracketed("if");
        const cond = parseWhole(condTokens);
        checkCondition(cond, "if");
        eat(tokens);
        const thenBlock = parseBlockBody();
        eat(tokens);

        const children: Node[] = [cond, thenBlock];
        if (peek(tokens) === "else") {
            eat(tokens);
            if (peek(tokens) === "if") { eat(tokens); children.push(parseIf()); }
            else { eat(tokens); children.push(parseBlockBody()); eat(tokens); }
        }
        return { type: "If", children };
    }

    // an optional declared return type after a function's parameters: function f(int a): string { ... }
    function parseReturnType(): Ltype | undefined {
        if (peek(tokens) !== ":") return undefined;
        eat(tokens);
        const t = parseTypeAnnotation(tokens);
        if (!t) err(`Expected a return type after ':'`, peekTok(tokens));
        return t;
    }

    function parseBlockBody(): Node {
        const body: Node = { type: "Block", children: [] };
        while (peek(tokens) !== "}") {
            if (!tokens.length) err("Expected '}' before the end of the file");
            if (peek(tokens) === ";") { eat(tokens); continue; }   // empty statement
            body.children.push(parseStatement());
        }
        return body;
    }

    // a parameter list up to (not including) its ')': typed (int x, ptr<u8> p, map<string, int> m,
    // (int, string) t, fn(int): int f, P[] ps), untyped (x), or variadic (...xs)
    function parseFunctionParams(): Node[] {
        const params: Node[] = [];
        while (peek(tokens) !== ")") {
            if (peek(tokens) === ",") { eat(tokens); continue; }
            if (peek(tokens) === "...") {
                eat(tokens);
                const vname = eat(tokens)!;
                params.push({ type: "Identifier", value: "..." + vname, varType: "int[]" as Ltype, children: [], isConst: false });
                continue;
            }
            const paramType = parseTypeAnnotation(tokens);
            if (paramType) {
                // int[][] (parseTypeAnnotation reads one [])
                let t: string = paramType;
                if (t.endsWith("[]") && peek(tokens) === "[" && tokens[1]?.value === "]") { eat(tokens); eat(tokens); t += "[]"; }
                params.push({ type: "Identifier", value: eat(tokens)!, varType: t as Ltype, children: [] });
                continue;
            }
            params.push({ type: "Identifier", value: eat(tokens)!, children: [] });
        }
        return params;
    }

    // packed struct S { var f: u16; ... }: fields only, laid out in order with no padding
    function parsePackedStruct(at: Token): Node {
        const name = eat(tokens);
        if (peek(tokens) !== "{") err(`Expected '{' after packed struct ${name}`, peekTok(tokens));
        eat(tokens);
        const fields: Node[] = [];
        while (peek(tokens) !== "}") {
            const ftok = peekTok(tokens);
            const kw = eat(tokens);
            if (kw !== "var") err(`A packed struct only has fields: expected 'var name: type;', got '${kw}'`, ftok);
            const fieldName = eat(tokens);
            if (peek(tokens) !== ":") err(`Expected ':' after the field name ${fieldName}`, peekTok(tokens));
            eat(tokens);
            const fieldType = parseTypeAnnotation(tokens);
            if (!fieldType) err(`Expected a type for field ${fieldName}`, peekTok(tokens));
            if (peek(tokens) !== ";") err(`Expected ';' after field ${fieldName} (packed struct fields can't have defaults)`, peekTok(tokens));
            eat(tokens);
            fields.push({ type: "StructField", value: fieldName, varType: fieldType, children: [], line: ftok?.line, col: ftok?.col });
        }
        eat(tokens);
        return { type: "PackedStructDef", value: name, children: fields, line: at.line, col: at.col };
    }

    while (tokens.length) {
        const tok = eatTok(tokens);
        if (!tok) break;
        const t = tok.value;
        if (t === ";") continue;   // empty statement (`};` after a function)

        // interrupt fn name(ptr<InterruptFrame> frame[, u64 error_code]) { ... }
        const isInterrupt = t === "interrupt" && (peek(tokens) === "fn" || peek(tokens) === "function");
        if (isInterrupt) eat(tokens);
        if (t === "function" || t === "fn" || isInterrupt) {
            const name = eat(tokens);
            eat(tokens);
            const params = parseFunctionParams();
            eat(tokens);
            const returnType = parseReturnType();
            eat(tokens);
            const body = parseBlockBody();
            eat(tokens);
            program.children.push({ type: "Function", value: name, varType: returnType, children: [...params, body], line: tok.line, col: tok.col,
                                    ...(isInterrupt ? { interrupt: true } : {}) });
            continue;
        }

        if (t === "struct") {
            program.children.push(parseStruct());
            continue;
        }

        if (t === "packed" && peek(tokens) === "struct") {
            eat(tokens);
            program.children.push(parsePackedStruct(tok));
            continue;
        }

        // extern fn name(u64 a, u16 b): u32;  a function defined in assembly or C
        if (t === "extern" && (peek(tokens) === "fn" || peek(tokens) === "function")) {
            eat(tokens);
            const name = eat(tokens);
            if (peek(tokens) !== "(") err(`Expected '(' after extern fn ${name}`, peekTok(tokens));
            eat(tokens);
            const params = parseFunctionParams();
            eat(tokens);
            const returnType = parseReturnType();
            if (peek(tokens) !== ";") err(`Expected ';' after extern fn ${name}(...): an extern function has no body`, peekTok(tokens));
            eat(tokens);
            program.children.push({ type: "ExternFn", value: name, varType: returnType, children: params, line: tok.line, col: tok.col });
            continue;
        }

        if (t === "var" || t === "let" || t === "const") {
            const { name, varType } = parseDeclHead(tokens, "variable");
            if (peek(tokens) !== "=") err(`Expected '=' and a value after ${name}, got '${peek(tokens) || "end of file"}'`, peekTok(tokens) ?? tok);
            eat(tokens);
            const expr = untilSemicolon();
            if (!expr.length) err(`Expected a value after '=' for ${name}`, tok);
            program.children.push({ type: "VarDecl", value: name, varType, isConst: t === "const", children: [parseWhole(expr)], line: tok.line, col: tok.col });
            continue;
        }

        if (t === "main") {
            eat(tokens); eat(tokens); eat(tokens);
            const body = parseBlockBody();
            eat(tokens);
            program.children.push({ type: "Function", value: "main", children: [body], line: tok.line, col: tok.col });
            continue;
        }

        err(`Unexpected '${t}' at the top level: expected a function, struct, variable or main()`, tok);
    }

    rewriteFieldCalls(program);
    return program;
}

module.exports = { parse, parseWithPos, SIZED_INTS };
