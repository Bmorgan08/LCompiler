// Language test suite - covers LANGUAGE.md section by section.
// Run: node Test/LanguageTests.js [filter] [--verbose] [--memcheck] [--leaks] [--bugs]

const { runSuite } = require("./harness");

const lines = (...xs) => xs.join("\n");

// wraps statements in a main() that returns 0
const main = body => `main() {\n${body}\n    return 0;\n}\n`;

// raw memory for the pointer tests: the C library's malloc and free, declared with extern fn
const MEM = `extern fn malloc(u64 size): ptr<u8>;\nextern fn free(ptr<u8> p);\n`;

const tests = [

    // ── Program structure ────────────────────────────────────────────────

    { name: "structure: minimal main", source: main(`print(1);`), expected: "1" },
    { name: "structure: main written as 'function main()'",
      source: `function main() {\n    print(7);\n    return 0;\n}`, expected: "7" },
    { name: "structure: function declared after use",
      source: main(`print(later(4));`) + `function later(int x) { return x * 10; }`, expected: "40" },
    { name: "structure: main returning non-zero sets exit code",
      source: `main() {\n    print(1);\n    return 3;\n}`, expected: "1", exitCode: 3 },
    { name: "structure: line comments everywhere",
      source: `// leading comment\nmain() { // after brace\n    print(1); // trailing\n    // own line\n    return 0;\n}\n// final comment without newline at end`,
      expected: "1" },

    // ── Types and variables ──────────────────────────────────────────────

    { name: "vars: var/let/const are all accepted",
      source: main(`var a = 1;\n let b = 2;\n const c = 3;\n print(a + b + c);`), expected: "6" },
    { name: "const: reassigning a const local is an error",
      source: main(`const c = 3;\n c = 4;\n print(c);`), shouldError: true, errorMatch: /Cannot assign to const variable 'c'/ },
    { name: "vars: inferred string",
      source: main(`var s = "hi";\n print(s);`), expected: "hi" },
    { name: "vars: inferred float",
      source: main(`var f = 1.5;\n print(f);`), expected: "1.5" },
    { name: "vars: bool prints as true/false (B77)",
      source: main(`var bool t = true;\n var bool f = false;\n print(t);\n print(f);`), expected: "true\nfalse" },
    { name: "vars: int to float widening on declaration",
      source: main(`var float f = 3;\n print(f * 1.5);`), expected: "4.5" },
    { name: "vars: float to int truncation on declaration",
      source: main(`var int n = 9.9;\n print(n);`), expected: "9" },
    { name: "vars: negative float to int truncates towards zero",
      source: main(`var int n = -9.9;\n print(n);`), expected: "-9" },
    { name: "vars: reassignment",
      source: main(`var x = 1;\n x = 2;\n x = x + 5;\n print(x);`), expected: "7" },
    { name: "vars: block scoped variable with same name in sibling blocks",
      source: main(`if (true) { var a = 1; print(a); }\n if (true) { var a = 2; print(a); }`), expected: "1\n2" },
    { name: "vars: hex literals",
      source: main(`print(0xFF);\n print(0x10);\n print(0x0);\n print(0XaB);`), expected: "255\n16\n0\n171" },
    { name: "vars: binary literals (B65)",
      source: main(`print(0b00100000);\n print(0B101);\n print(0b1111_0000);\n print(0b0);\n var u8 mask = 0b11111111;\n print(mask);`), expected: "32\n5\n240\n0\n255" },

    // 64-bit integers
    { name: "int64: print value above 2^31",
      source: main(`var int a = 2147483647;\n a = a + 1;\n print(a);`), expected: "2147483648" },
    { name: "int64: print value below -2^31",
      source: main(`var int a = -2147483647;\n a = a - 10;\n print(a);`), expected: "-2147483657" },
    { name: "int64: multiplication into 64-bit range",
      source: main(`var int a = 100000;\n var int b = a * a;\n print(b / 1000);`), expected: "10000000" },
    { name: "int64: large product printed",
      source: main(`var int a = 3000000;\n print(a * a);`), expected: "9000000000000" },
    { name: "int64: literal above 2^31",
      source: main(`var int big = 3000000000;\n print(big / 1000);`), expected: "3000000" },
    { name: "int64: negative literal below -2^31",
      source: main(`var int big = -3000000000;\n print(big / 1000);`), expected: "-3000000" },
    { name: "int64: hex literal above 2^31",
      source: main(`var int m = 0xFFFFFFFF;\n print(m / 65536);`), expected: "65535" },
    { name: "int64: literal above 2^31 in comparison",
      source: main(`var int a = 800000000;\n if (a < 5000000000) { print(1); } else { print(0); }`), expected: "1" },
    { name: "int64: overflow wraps",
      source: main(`var int a = 4611686018427387904;\n var int b = a + a;\n if (b < 0) { print(1); } else { print(0); }`),
      expected: "1" },
    { name: "int64: factorial 20",
      source: `function fact(int n) {\n    if (n <= 1) { return 1; }\n    return n * fact(n - 1);\n}\n` +
              main(`print(fact(20));`), expected: "2432902008176640000" },
    { name: "int64: factorial 20 checked without printing",
      source: `function fact(int n) {\n    if (n <= 1) { return 1; }\n    return n * fact(n - 1);\n}\n` +
              main(`print(fact(20) / 1000000 / 1000000);`), expected: "2432902" },

    { name: "int64: decimal literal above 2^53 keeps every digit",
      source: main(`var int a = 9007199254740993;\n print(a);`), expected: "9007199254740993" },
    { name: "int64: largest int literal",
      source: main(`var int a = 9223372036854775807;\n print(a);\n print(a % 10);`), expected: "9223372036854775807\n7" },
    { name: "int64: 64-bit hex literal",
      source: main(`var int a = 0x7FFFFFFFFFFFFFFF;\n print(a);\n var int m = 0xFFFFFFFFFFFFFFFF;\n print(m);`), expected: "9223372036854775807\n-1" },

    // ── Operators ────────────────────────────────────────────────────────

    { name: "ops: precedence * over +",
      source: main(`var a = 2;\n print(a + 3 * 4);`), expected: "14" },
    { name: "ops: parentheses",
      source: main(`var a = 2;\n print((a + 3) * 4);`), expected: "20" },
    { name: "ops: subtraction is left associative",
      source: main(`var a = 10;\n print(a - 3 - 2);`), expected: "5" },
    { name: "ops: division is left associative",
      source: main(`var a = 100;\n print(a / 10 / 5);`), expected: "2" },
    { name: "ops: mixed * / % same precedence left to right",
      source: main(`var a = 7;\n print(a * 3 % 4);\n print(a % 4 * 3);`), expected: "1\n9" },
    { name: "ops: comparison binds looser than arithmetic",
      source: main(`var a = 2;\n print(a + 1 == 3);`), expected: "true" },
    { name: "ops: && binds tighter than ||",
      source: main(`var t = 1;\n var f = 0;\n print(t || f && f);`), expected: "true"  },
    { name: "ops: integer division truncates towards zero",
      source: main(`var a = 7;\n var b = -7;\n print(a / 2);\n print(b / 2);`), expected: "3\n-3" },
    { name: "ops: modulo takes the sign of the dividend",
      source: main(`var a = 7;\n var b = -7;\n print(a % 3);\n print(b % 3);`), expected: "1\n-1" },
    { name: "ops: all comparisons on ints",
      source: main(`var a = 3;\n var b = 5;\n print(a < b);\n print(a <= b);\n print(a > b);\n print(a >= b);\n print(a == b);\n print(a != b);\n print(a <= 3);\n print(a >= 3);`),
      expected: "true\ntrue\nfalse\nfalse\nfalse\ntrue\ntrue\ntrue" },
    { name: "ops: unary minus on variable and expression",
      source: main(`var a = 4;\n print(-a);\n print(-(a + 1));`), expected: "-4\n-5" },
    { name: "ops: logical not",
      source: main(`var a = 0;\n var b = 5;\n print(!a);\n print(!b);\n print(!!b);`), expected: "1\n0\n1" },
    { name: "ops: && and || produce true or false",
      source: main(`var a = 3;\n var b = 7;\n var z = 0;\n print(a && b);\n print(z || b);\n print(a || z);\n print(z && b);`),
      expected: "true\ntrue\ntrue\nfalse"  },
    { name: "ops: && short-circuits",
      source: `function side() {\n    print(99);\n    return 1;\n}\n` + main(`var z = 0;\n if (z && side()) { print(1); }\n print(2);`),
      expected: "2" },
    { name: "ops: || short-circuits",
      source: `function side() {\n    print(99);\n    return 1;\n}\n` + main(`var o = 1;\n if (o || side()) { print(1); }`),
      expected: "1" },
    { name: "ops: && and || in a loop condition",
      source: main(`var i = 0;\n var n = 0;\n while (i < 100 && (n < 30 || i % 2 == 0)) {\n n += 3;\n i++;\n }\n print(i);\n print(n);`),
      expected: "11\n33", memcheck: true },
    { name: "ops: deeply nested && and ||",
      source: `function f(int a, int b, int c, int d) { return a && (b || (c && !d)); }\n` +
              main(`print(f(1, 0, 1, 0));\n print(f(1, 0, 1, 1));\n print(f(0, 1, 1, 0));\n print(f(1, 1, 0, 1));`),
      expected: "1\n0\n0\n1", memcheck: true },
    { name: "ops: nested short-circuit skips side effects at every level",
      source: `function side(int v) {\n    print(v);\n    return v;\n}\n` +
              main(`var r = side(0) && (side(1) || side(2));\n print(r);\n var q = side(3) || (side(0) && side(4));\n print(q);`),
      expected: "0\nfalse\n3\ntrue", memcheck: true },
    { name: "ops: compound assignment operators",
      source: main(`var x = 10;\n x += 5;\n print(x);\n x -= 3;\n print(x);\n x *= 2;\n print(x);\n x /= 4;\n print(x);\n x %= 4;\n print(x);`),
      expected: "15\n12\n24\n6\n2" },
    { name: "ops: compound assignment with expression on the right",
      source: main(`var x = 1;\n var y = 2;\n x += y * 3 + 1;\n print(x);`), expected: "8" },
    { name: "ops: postfix increment returns old value",
      source: main(`var a = 5;\n var b = a++;\n print(b);\n print(a);`), expected: "5\n6"  },
    { name: "ops: postfix decrement returns old value",
      source: main(`var a = 5;\n var b = a--;\n print(b);\n print(a);`), expected: "5\n4"  },
    { name: "ops: prefix increment returns new value",
      source: main(`var a = 5;\n var b = ++a;\n print(b);\n print(a);`), expected: "6\n6" },
    { name: "ops: prefix decrement as a statement",
      source: main(`var a = 5;\n --a;\n print(a);`), expected: "4" },

    // constant folding
    { name: "fold: integer arithmetic",
      source: main(`print(2 + 3 * 4);\n print(20 - 5 - 5);\n print(-(3 + 4));`), expected: "14\n10\n-7" },
    { name: "fold: integer division truncates",
      source: main(`print(7 / 2);`), expected: "3" },
    { name: "fold: negative integer division truncates towards zero",
      source: main(`print(-7 / 2);`), expected: "-3" },
    { name: "fold: integer division used in a variable",
      source: main(`var int half = 9 / 2;\n print(half * 2);`), expected: "8" },
    { name: "fold: comparisons",
      source: main(`print(3 < 5);\n print(3 > 5);\n print(4 == 4);\n print(4 != 4);`), expected: "true\nfalse\ntrue\nfalse" },
    { name: "fold: float product keeps float type",
      source: main(`var x = 2.0 * 3.0;\n print(x / 4.0);`), expected: "1.5" },
    { name: "fold: fractional float result",
      source: main(`var float q = 1.0 / 4.0;\n print(q);`), expected: "0.25" },
    { name: "fold: float product with integral result above 2^32",
      source: main(`var b = 396.0 * 396.0 * 396.0 * 396.0;\n print(b / 2.0);`), expected: "1.22956e+10" },
    { name: "fold: integer product above 2^31",
      source: main(`var int big = 100000 * 100000;\n print(big / 1000);`), expected: "10000000" },

    { name: "fold: integer overflow wraps at 64 bits",
      source: main(`print(9223372036854775807 + 1);`), expected: "-9223372036854775808" },
    { name: "fold: float literal times int literal is a float",
      source: main(`var x = 2.5 * 2;\n print(x / 2.0);`), expected: "2.5" },
    { name: "fold: folded float passed to a float parameter",
      source: `import math;\n` + main(`print(math_sqrt(2.0 * 8.0));`), expected: "4" },

    // ── Control flow ─────────────────────────────────────────────────────

    { name: "if: no else, condition false",
      source: main(`var a = 0;\n if (a) { print(1); }\n print(2);`), expected: "2" },
    { name: "if: else-if chain picks each branch",
      source: `function pick(int x) {\n    if (x < 0) { return -1; } else if (x == 0) { return 0; } else if (x < 10) { return 1; } else { return 2; }\n}\n` +
              main(`print(pick(-5));\n print(pick(0));\n print(pick(5));\n print(pick(50));`),
      expected: "-1\n0\n1\n2" },
    { name: "if: nested ifs",
      source: main(`var a = 3;\n var b = 4;\n if (a > 1) {\n if (b > 5) { print(1); } else { print(2); }\n } else { print(3); }`),
      expected: "2" },
    { name: "if: condition is any non-zero int",
      source: main(`var a = -3;\n if (a) { print(1); } else { print(0); }`), expected: "1" },
    { name: "if: literal true/false branches are removed by DCE",
      source: main(`if (true) { print(1); } else { print(2); }\n if (false) { print(3); } else { print(4); }\n if (false) { print(5); }`),
      expected: "1\n4"  },

    { name: "while: counts",
      source: main(`var i = 0;\n while (i < 5) { i++; }\n print(i);`), expected: "5" },
    { name: "while: break",
      source: main(`var i = 0;\n while (true) {\n if (i == 3) { break; }\n i++;\n }\n print(i);`), expected: "3" },
    { name: "while: continue",
      source: main(`var i = 0;\n var s = 0;\n while (i < 10) {\n i++;\n if (i % 2 == 0) { continue; }\n s += i;\n }\n print(s);`),
      expected: "25" },
    { name: "while: nested loops with inner break",
      source: main(`var i = 0;\n var n = 0;\n while (i < 4) {\n var j = 0;\n while (true) {\n if (j == i) { break; }\n n++;\n j++;\n }\n i++;\n }\n print(n);`),
      expected: "6" },

    { name: "for: basic sum",
      source: main(`var s = 0;\n for (var int i = 1; i <= 10; i++) { s += i; }\n print(s);`), expected: "55" },
    { name: "for: step of two",
      source: main(`var s = 0;\n for (var int i = 0; i < 10; i += 2) { s += i; }\n print(s);`), expected: "20" },
    { name: "for: counting down",
      source: main(`for (var int i = 3; i > 0; i--) { print(i); }`), expected: "3\n2\n1" },
    { name: "for: continue still runs the update",
      source: main(`var s = 0;\n for (var int i = 0; i < 10; i++) {\n if (i % 2 == 0) { continue; }\n s += i;\n }\n print(s);`),
      expected: "25" },
    { name: "for: break",
      source: main(`var last = 0;\n for (var int i = 0; i < 100; i++) {\n if (i == 7) { break; }\n last = i;\n }\n print(last);`),
      expected: "6" },
    { name: "for: init assigns an existing variable",
      source: main(`var i = 99;\n for (i = 0; i < 3; i++) { }\n print(i);`), expected: "3" },
    { name: "for: nested loops",
      source: main(`var n = 0;\n for (var int i = 0; i < 4; i++) {\n for (var int j = 0; j < 3; j++) { n += i * j; }\n }\n print(n);`),
      expected: "18" },
    { name: "for: loop that never runs",
      source: main(`for (var int i = 5; i < 5; i++) { print(i); }\n print(0);`), expected: "0" },

    { name: "for-in: sum",
      source: main(`var int[] a = [1, 2, 3, 4];\n var s = 0;\n for (v in a) { s += v; }\n print(s);`), expected: "10" },
    { name: "for-in: empty array",
      source: main(`var int[] a = new int[0];\n for (v in a) { print(v); }\n print(0);`), expected: "0" },
    { name: "for-in: break",
      source: main(`var int[] a = [5, 6, 7, 8];\n for (v in a) {\n if (v == 7) { break; }\n print(v);\n }`), expected: "5\n6" },
    { name: "for-in: nested",
      source: main(`var int[] a = [1, 2];\n var int[] b = [10, 20];\n for (x in a) {\n for (y in b) { print(x + y); }\n }`),
      expected: "11\n21\n12\n22" },
    { name: "for-in: continue skips to the next element",
      source: main(`var int[] a = [1, 2, 3, 4];\n for (x in a) {\n if (x % 2 == 0) { continue; }\n print(x);\n }`), expected: "1\n3" },

    { name: "match: literal arms",
      source: `function name(int x) {\n    match (x) {\n        1 => { return 10; }\n        2 => { return 20; }\n        _ => { return 0; }\n    }\n    return -1;\n}\n` +
              main(`print(name(1));\n print(name(2));\n print(name(3));`), expected: "10\n20\n0" },
    { name: "match: no arm matches and no wildcard",
      source: main(`var x = 9;\n match (x) {\n 1 => { print(1); }\n }\n print(0);`), expected: "0" },
    { name: "match: negative pattern",
      source: main(`var x = -1;\n match (x) {\n -1 => { print(1); }\n _ => { print(0); }\n }`), expected: "1" },
    { name: "match: arm with several statements",
      source: main(`var x = 2;\n match (x) {\n 2 => {\n var y = x * 5;\n print(y);\n print(y + 1);\n }\n _ => { print(0); }\n }`),
      expected: "10\n11" },
    { name: "match: inside a loop",
      source: main(`var i = 0;\n while (i < 3) {\n match (i) {\n 0 => { print(100); }\n _ => { print(i); }\n }\n i++;\n }`),
      expected: "100\n1\n2" },

    // ── Functions ────────────────────────────────────────────────────────

    { name: "fn: recursion (fibonacci)",
      source: `function fib(int n) {\n    if (n < 2) { return n; }\n    return fib(n - 1) + fib(n - 2);\n}\n` + main(`print(fib(20));`),
      expected: "6765" },
    { name: "fn: mutual recursion",
      source: `function even(int n) {\n    if (n == 0) { return 1; }\n    return odd(n - 1);\n}\nfunction odd(int n) {\n    if (n == 0) { return 0; }\n    return even(n - 1);\n}\n` +
              main(`print(even(10));\n print(odd(7));`), expected: "1\n1" },
    { name: "fn: deep recursion",
      source: `function depth(int n) {\n    if (n == 0) { return 0; }\n    return 1 + depth(n - 1);\n}\n` + main(`print(depth(10000));`),
      expected: "10000" },
    { name: "fn: six int parameters",
      source: `function f(int a, int b, int c, int d, int e, int g) {\n    return a + b * 2 + c * 3 + d * 4 + e * 5 + g * 6;\n}\n` +
              main(`print(f(1, 2, 3, 4, 5, 6));`), expected: "91" },
    { name: "fn: arguments are evaluated expressions",
      source: `function add(int a, int b) { return a + b; }\n` + main(`var x = 3;\n print(add(x * 2, add(x, 1)));`), expected: "10" },
    { name: "fn: early return from inside a loop",
      source: `function first(int[] a, int want) {\n    var i = 0;\n    while (i < a.len()) {\n        if (a[i] == want) { return i; }\n        i++;\n    }\n    return -1;\n}\n` +
              main(`var int[] a = [4, 8, 15, 16];\n print(first(a, 15));\n print(first(a, 3));`), expected: "2\n-1" },
    { name: "fn: parameters are copies",
      source: `function bump(int x) {\n    x = x + 1;\n    return x;\n}\n` + main(`var a = 1;\n print(bump(a));\n print(a);`),
      expected: "2\n1" },
    { name: "fn: float parameters and return",
      source: `function avg(float a, float b) { return (a + b) / 2.0; }\n` + main(`print(avg(1.0, 2.0));`), expected: "1.5" },
    { name: "fn: float return used in int context",
      source: `function half(float a) { return a / 2.0; }\n` + main(`var int n = half(9.0);\n print(n);`), expected: "4" },
    { name: "fn: int and float parameters mixed",
      source: `function f(int a, float b, int c) {\n    var int bi = b;\n    return a * 100 + bi * 10 + c;\n}\n` +
              main(`print(f(1, 2.0, 3));`), expected: "123"  },
    { name: "fn: float then int parameter",
      source: `function scale(float f, int n) {\n    var float nf = n;\n    return f * nf;\n}\n` + main(`print(scale(1.5, 4));`),
      expected: "6"  },
    { name: "fn: interleaved int and float parameters",
      source: `function f(int a, float b, int c, float d, int e, float g) {\n    var int bi = b * 10.0;\n    var int di = d * 10.0;\n    var int gi = g * 10.0;\n    return a + bi * 10 + c * 100 + di * 1000 + e * 10000 + gi * 100000;\n}\n` +
              main(`print(f(1, 0.2, 3, 0.4, 5, 0.6));`), expected: "654321" },
    { name: "fn: returns string",
      source: `function greet(string n) { return "hi " + n; }\n` + main(`print(greet("bob"));`), expected: "hi bob" },
    { name: "fn: returns array",
      source: `function make(int n) {\n    var int[] a = new int[n];\n    a[n - 1] = 42;\n    return a;\n}\n` +
              main(`var int[] r = make(3);\n print(r.len());\n print(r[2]);`), expected: "3\n42" },
    { name: "fn: returns tuple",
      source: `function minMax(int a, int b) {\n    if (a < b) { return (a, b); }\n    return (b, a);\n}\n` +
              main(`var r = minMax(9, 4);\n print(r.0);\n print(r.1);`), expected: "4\n9", memcheck: true },
    { name: "fn: called as a statement, result ignored",
      source: `function show(int x) {\n    print(x);\n    return 0;\n}\n` + main(`show(5);\n show(6);`), expected: "5\n6" },

    { name: "fn: function named like an x86 instruction",
      source: `function rep(int n) { return n * 2; }\nfunction add(int a, int b) { return a + b; }\nfunction push(int x) { return x + 1; }\n` +
              main(`print(rep(3));\n print(add(1, 2));\n print(push(9));`), expected: "6\n3\n10" },
    { name: "fn: string function calling a string function defined after it",
      source: `function a() { return b(); }\nfunction b() { return "x"; }\n` + main(`print(a());`), expected: "x" },
    { name: "fn: float function calling a float function defined after it",
      source: `function a() { return b(); }\nfunction b() { return 1.5; }\n` + main(`print(a());`), expected: "1.5" },

    // globals
    { name: "globals: int read in main",
      source: `var int G = 41;\n` + main(`print(G + 1);`), expected: "42" },
    { name: "globals: int written by a function",
      source: `var int counter = 0;\nfunction bump() {\n    counter = counter + 1;\n    return 0;\n}\n` + main(`bump();\n bump();\n bump();\n print(counter);`),
      expected: "3"  },
    { name: "globals: string read in main",
      source: `var string NAME = "world";\n` + main(`print("hello " + NAME);`), expected: "hello world" },
    { name: "globals: string printed from a function defined before main",
      source: `var string NAME = "world";\nfunction show() {\n    print(NAME);\n    return 0;\n}\n` + main(`show();`), expected: "world"  },
    { name: "globals: float read in a function",
      source: `var float SCALE = 2.5;\nfunction scaled(float x) { return x * SCALE; }\n` + main(`print(scaled(2.0));`), expected: "5"  },

    { name: "globals: float printed from a function",
      source: `var float G = 2.5;\nfunction show() {\n    print(G);\n    return 0;\n}\n` + main(`show();`), expected: "2.5" },
    { name: "globals: float added to itself in a function",
      source: `var float G = 2.5;\nfunction twice() { return G + G; }\n` + main(`print(twice());`), expected: "5" },
    { name: "globals: float copied to a local in a function",
      source: `var float G = 1.25;\nfunction f() {\n    var y = G;\n    return y * 4.0;\n}\n` + main(`print(f());`), expected: "5" },
    { name: "globals: string concatenated in a function",
      source: `var string P = "pre";\nfunction tag(string s) {\n    var string r = P + s;\n    return r;\n}\n` + main(`print(tag("fix"));`), expected: "prefix" },
    { name: "globals: string compared in a function",
      source: `var string P = "abc";\nfunction same(string s) { return s == P; }\n` + main(`print(same("abc"));\n print(same("abd"));`), expected: "1\n0" },
    { name: "globals: written in a loop, read after a call",
      source: `var int total = 0;\nfunction add(int n) {\n    total = total + n;\n    return 0;\n}\n` + main(`var i = 1;\n while (i <= 4) {\n add(i);\n i++;\n }\n print(total);\n total = 100;\n add(1);\n print(total);`), expected: "10\n101" },

    // ── Arrays ───────────────────────────────────────────────────────────

    { name: "array: literal, index, len",
      source: main(`var int[] a = [3, 1, 4, 1, 5];\n print(a[0]);\n print(a[4]);\n print(a.len());`), expected: "3\n5\n5" },
    { name: "array: new is zero-initialised",
      source: main(`var int[] a = new int[4];\n print(a[0] + a[1] + a[2] + a[3]);`), expected: "0"  },
    { name: "array: size from a variable",
      source: main(`var n = 6;\n var int[] a = new int[n];\n print(a.len());`), expected: "6" },
    { name: "array: write then read with variable index",
      source: main(`var int[] a = new int[5];\n for (var int i = 0; i < 5; i++) { a[i] = i * i; }\n print(a[3]);\n print(a[4]);`),
      expected: "9\n16" },
    { name: "array: index is an expression",
      source: main(`var int[] a = [10, 20, 30];\n var i = 1;\n print(a[i + 1]);\n print(a[a.len() - 3]);`), expected: "30\n10" },
    { name: "array: element used in arithmetic",
      source: main(`var int[] a = [2, 3];\n print(a[0] * a[1] + 1);`), expected: "7" },
    { name: "array: store 64-bit value",
      source: main(`var int[] a = new int[1];\n var int big = 2000000000;\n a[0] = big * 4;\n print(a[0] / 1000);`), expected: "8000000" },
    { name: "array: passed by reference",
      source: `function fill(int[] a, int v) {\n    for (var int i = 0; i < a.len(); i++) { a[i] = v; }\n    return 0;\n}\n` +
              main(`var int[] a = new int[3];\n fill(a, 7);\n print(a[0] + a[1] + a[2]);`), expected: "21" },
    { name: "array: runtime out of bounds (too large)",
      source: main(`var int[] a = new int[3];\n var i = 3;\n print(a[i]);`), expected: "", exitCode: 1, stderrMatch: /Error: index out of bounds/ },
    { name: "array: runtime out of bounds (negative)",
      source: main(`var int[] a = new int[3];\n var i = -1;\n print(a[i]);`), expected: "", exitCode: 1, stderrMatch: /Error: index out of bounds/  },
    { name: "array: runtime out of bounds on store",
      source: main(`var int[] a = new int[3];\n var i = 5;\n a[i] = 1;\n print(0);`), expected: "", exitCode: 1, stderrMatch: /Error: index out of bounds/ },
    { name: "array: runtime out of bounds on store (negative)",
      source: main(`var int[] a = new int[3];\n var i = -2;\n a[i] = 1;\n print(0);`), expected: "", exitCode: 1, stderrMatch: /Error: index out of bounds/ },
    { name: "array: constant negative index is a compile error",
      source: main(`var int[] a = [1, 2];\n print(a[-1]);`), shouldError: true },
    { name: "array: large array",
      source: main(`var n = 1000000;\n var int[] a = new int[n];\n for (var int i = 0; i < n; i++) { a[i] = i; }\n var s = 0;\n for (v in a) { s += v; }\n print(s / 1000);`),
      expected: "499999500" },
    { name: "array: slice",
      source: main(`var int[] a = [10, 20, 30, 40, 50];\n var int[] b = a[1..4];\n print(b.len());\n print(b[0]);\n print(b[2]);`),
      expected: "3\n20\n40" },
    { name: "array: slice with variable bounds",
      source: main(`var int[] a = [1, 2, 3, 4, 5];\n var lo = 2;\n var hi = 5;\n var int[] b = a[lo..hi];\n var s = 0;\n for (v in b) { s += v; }\n print(s);`),
      expected: "12"  },
    { name: "array: slice with parameter and expression bounds",
      source: `function mid(int[] a, int lo, int hi) {\n    var int[] b = a[lo + 1..hi - 1];\n    var s = 0;\n    for (v in b) { s = s * 10 + v; }\n    return s;\n}\n` +
              main(`var int[] a = [1, 2, 3, 4, 5, 6];\n print(mid(a, 0, 5));\n print(mid(a, 2, 6));`), expected: "234\n45" },
    { name: "array: empty slice",
      source: main(`var int[] a = [1, 2, 3];\n var int[] b = a[2..2];\n print(b.len());`), expected: "0" },

    { name: "array2d: create, write, read",
      source: main(`var int[][] m = new int[3][4];\n m[2][3] = 9;\n m[0][0] = 1;\n print(m[2][3] + m[0][0] + m[1][1]);`), expected: "10"  },
    { name: "array2d: sizes from variables",
      source: main(`var r = 3;\n var c = 5;\n var int[][] m = new int[r][c];\n for (var int i = 0; i < r; i++) {\n for (var int j = 0; j < c; j++) { m[i][j] = i * 10 + j; }\n }\n print(m[2][4]);`),
      expected: "24" },
    { name: "array2d: row count via len",
      source: main(`var int[][] m = new int[4][2];\n print(m.len());`), expected: "4" },
    { name: "array2d: passed to a function",
      source: `function total(int[][] m, int r, int c) {\n    var s = 0;\n    for (var int i = 0; i < r; i++) {\n        for (var int j = 0; j < c; j++) { s += m[i][j]; }\n    }\n    return s;\n}\n` +
              main(`var int[][] m = new int[2][2];\n m[0][0] = 1;\n m[0][1] = 2;\n m[1][0] = 3;\n m[1][1] = 4;\n print(total(m, 2, 2));`),
      expected: "10" },

    // ── Strings ──────────────────────────────────────────────────────────

    { name: "string: concat chain",
      source: main(`var string a = "ab";\n var string b = a + "cd" + "ef";\n print(b);`), expected: "abcdef" },
    { name: "string: += appends",
      source: main(`var string s = "ab";\n s += "cd";\n print(s);`), expected: "abcd", memcheck: true },
    { name: "string: += in a loop frees each old value (no leak)",
      source: main(`var string s = "";\n var i = 0;\n while (i < 3) {\n s += inttostr(i);\n i++;\n }\n print(s);`), expected: "012", memcheck: true, leaks: true },
    { name: "string: concat with empty string",
      source: main(`var string a = "";\n var string b = a + "x" + "";\n print(b);\n print(len(b));`), expected: "x\n1" },
    { name: "string: len",
      source: main(`print(len("hello"));\n print(len(""));`), expected: "5\n0" },
    { name: "string: char access returns ascii code",
      source: main(`var string s = "AZ";\n print(s[0]);\n print(s[1]);`), expected: "65\n90" },
    { name: "string: equality and inequality",
      source: main(`var string a = "cat";\n var string b = "ca" + "t";\n print(a == b);\n print(a != b);\n print(a == "dog");`),
      expected: "true\nfalse\nfalse" },
    { name: "string: inttostr of negative",
      source: main(`print(inttostr(-42));`), expected: "-42" },
    { name: "string: inttostr of 64-bit value",
      source: main(`var int a = 3000000;\n print(inttostr(a * a));`), expected: "9000000000000" },
    { name: "string: strtoint of negative",
      source: main(`print(strtoint("-17") + 1);`), expected: "-16" },
    { name: "string: concat with inttostr",
      source: main(`var n = 7;\n print("n=" + inttostr(n));`), expected: "n=7" },
    { name: "string: result of 300 characters",
      source: main(`var string a = "0123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789";\n var string b = a + a + a;\n print(len(b));`),
      expected: "300", memcheck: true },
    { name: "string: escape sequences",
      source: main(`print("a\\tb\\nc");\n print("q: \\" b: \\\\ end");\n print(len("x\\ny"));`), expected: "a\tb\nc\nq: \" b: \\ end\n3", exact: false },
    { name: "string: repeated doubling to 1600 characters",
      source: main(`var string a = "0123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789";\n var string b = a + a;\n var string c = b + b;\n var string d = c + c;\n var string e = d + d;\n print(len(e));\n print(e == d + d);`),
      expected: "1600\ntrue", memcheck: true },
    { name: "string: literal containing an apostrophe",
      source: main(`print("it's");`), expected: "it's"  },
    { name: "string: reassigned from itself in a while loop",
      source: `function pad(int n, int width) {\n    var string s = inttostr(n);\n    while (len(s) < width) {\n        s = "0" + s;\n    }\n    return s;\n}\n` +
              main(`print(pad(42, 5));`), expected: "00042", memcheck: true },
    { name: "string: built up in a while loop",
      source: main(`var string s = "";\n var i = 0;\n while (i < 5) {\n s = s + "ab";\n i++;\n }\n print(s);`),
      expected: "ababababab", memcheck: true },
    { name: "string: built up in a for loop",
      source: main(`var string s = "";\n for (var int i = 0; i < 5; i++) {\n s = s + inttostr(i);\n }\n print(s);`),
      expected: "01234", memcheck: true },

    // ── Chars ────────────────────────────────────────────────────────────

    { name: "char: literal is its ascii code",
      source: main(`var int c = 'A';\n print(c);\n print('z' - 'a');`), expected: "65\n25" },
    { name: "char: printchar with a variable",
      source: main(`var int c = 'H';\n printchar(c);\n printchar(c + 1);`), expected: "HI", exact: true },
    { name: "char: printchar with a char literal",
      source: main(`printchar('o');\n printchar('k');`), expected: "ok", exact: true },
    { name: "char: printchar with an int literal",
      source: main(`printchar(72);\n printchar(10);`), expected: "H\n", exact: true },
    { name: "char: comparison",
      source: main(`var int c = 'm';\n if (c >= 'a' && c <= 'z') { print(1); } else { print(0); }`), expected: "1" },

    // ── Tuples ───────────────────────────────────────────────────────────

    { name: "tuple: string element prints as a string",
      source: main(`var t = (inttostr(7), 3);\n print(t.0);`), expected: "7" },
    { name: "tuple: literal string element prints as a string",
      source: main(`var t = (1, "hi");\n print(t.1);\n print(t.0);`), expected: "hi\n1", memcheck: true, leaks: true },
    { name: "struct: array field",
      source: `struct D {\n    var tags: int[];\n    var n: int;\n}\n` + main(`var d = D { tags: [4, 5, 6], n: 2 };\n var int[] x = d.tags;\n print(x.len());\n print(x[2] + d.n);`),
      expected: "3\n8", memcheck: true, leaks: true },
    { name: "struct: global struct field access",
      source: `struct P {\n    var name: string;\n}\nvar P gp = P { name: "a" };\n` + main(`print(gp.name);`), expected: "a" },
    { name: "struct: global struct with a method, updated in a function and reassigned",
      source: `struct P {\n    var name: string;\n    var n: int;\n    fn twice() { return this.n * 2; }\n}\nvar P gp = P { name: "a", n: 3 };\nfunction rename() {\n    gp.name = inttostr(7);\n    gp.n = 5;\n    return 0;\n}\n` +
              main(`print(gp.name);\n rename();\n print(gp.name);\n print(gp.twice());\n gp = P { name: "new", n: 1 };\n print(gp.name);`),
      expected: "a\n7\n10\nnew", memcheck: true, leaks: true },
    { name: "globals: declared after a struct with methods",
      source: `struct P {\n    var n: int;\n    fn twice() { return this.n * 2; }\n}\nvar int N = 7;\nvar int[] G = [4, 5];\n` + main(`print(N);\n print(G[1]);`),
      expected: "7\n5", memcheck: true, leaks: true },
    { name: "struct: array field in a child struct",
      source: `struct A {\n    var n: int;\n}\nstruct D extends A {\n    var tags: int[];\n}\n` + main(`var d = D { n: 1, tags: new int[2] };\n d.tags = new int[4];\n var int[] x = d.tags;\n print(x.len() + d.n);`),
      expected: "5", memcheck: true, leaks: true },
    { name: "tuple: three elements",
      source: main(`var t = (10, 20, 30);\n print(t.0 + t.1 + t.2);`), expected: "60" },
    { name: "tuple: elements are expressions",
      source: main(`var a = 3;\n var t = (a * 2, a + 1);\n print(t.0);\n print(t.1);`), expected: "6\n4" },

    // ── Structs ──────────────────────────────────────────────────────────

    { name: "struct: fields, method, mutation",
      source: `struct Point {\n    var x: int;\n    var y: int;\n    fn distSq() { return this.x * this.x + this.y * this.y; }\n}\n` +
              main(`var p = Point { x: 3, y: 4 };\n print(p.distSq());\n p.x = 6;\n p.y = 8;\n print(p.distSq());`),
      expected: "25\n100" },
    { name: "struct: method with parameters",
      source: `struct Acc {\n    var base: int;\n    fn plus(int a, int b) { return this.base + a + b; }\n}\n` +
              main(`var a = Acc { base: 100 };\n print(a.plus(20, 3));`), expected: "123" },
    { name: "struct: method calls another method via this",
      source: `struct R {\n    var w: int;\n    var h: int;\n    fn area() { return this.w * this.h; }\n    fn double() { return this.area() * 2; }\n}\n` +
              main(`var r = R { w: 3, h: 5 };\n print(r.double());`), expected: "30" },
    { name: "struct: passed to a function and modified",
      source: `struct Box {\n    var v: int;\n}\nfunction setv(Box b, int v) {\n    b.v = v;\n    return 0;\n}\n` +
              main(`var b = Box { v: 1 };\n setv(b, 9);\n print(b.v);`), expected: "9" },
    { name: "struct: string field",
      source: `struct P {\n    var name: string;\n}\n` + main(`var p = P { name: "ann" };\n print(p.name);\n print(len(p.name));`), expected: "ann\n3" },
    { name: "struct: const field assignment is an error",
      source: `struct C {\n    const id: int;\n}\n` + main(`var c = C { id: 1 };\n c.id = 2;`), shouldError: true },
    { name: "struct: three-level inheritance",
      source: `struct A {\n    var a: int;\n    fn who() { return 1; }\n}\nstruct B extends A {\n    var b: int;\n    overrides {\n        fn who() { return 2; }\n    }\n}\nstruct C extends B {\n    var c: int;\n    overrides {\n        fn who() { return 3; }\n    }\n}\n` +
              main(`var x = C { a: 1, b: 2, c: 3 };\n print(x.a + x.b + x.c);\n print(x.who());`), expected: "6\n3" },
    { name: "struct: dynamic dispatch through a parent-typed parameter",
      source: `struct Animal {\n    var legs: int;\n    fn speak() { return 0; }\n}\nstruct Dog extends Animal {\n    var good: int;\n    overrides {\n        fn speak() { return 1; }\n    }\n}\nfunction talk(Animal a) { return a.speak(); }\n` +
              main(`var d = Dog { legs: 4, good: 1 };\n var a = Animal { legs: 2 };\n print(talk(d));\n print(talk(a));`),
      expected: "1\n0" },
    { name: "struct: inherited method uses child's fields",
      source: `struct Base {\n    var n: int;\n    fn get() { return this.n; }\n}\nstruct Kid extends Base {\n    var m: int;\n}\n` +
              main(`var k = Kid { n: 5, m: 6 };\n print(k.get());\n print(k.m);`), expected: "5\n6" },
    { name: "struct: method assigns a field through this",
      source: `struct Counter {\n    var n: int;\n    fn inc() {\n        this.n = this.n + 1;\n        return 0;\n    }\n}\n` +
              main(`var c = Counter { n: 0 };\n c.inc();\n c.inc();\n print(c.n);`), expected: "2"  },
    { name: "struct: setter method with a parameter",
      source: `struct Box {\n    var v: int;\n    fn set(int x) {\n        this.v = x * 2;\n        return 0;\n    }\n}\n` +
              main(`var b = Box { v: 0 };\n b.set(21);\n print(b.v);`), expected: "42" },
    { name: "struct: inherited mutating method on a child instance",
      source: `struct Base {\n    var n: int;\n    fn bump() {\n        this.n = this.n + 10;\n        return 0;\n    }\n}\nstruct Kid extends Base {\n    var m: int;\n}\n` +
              main(`var k = Kid { n: 1, m: 2 };\n k.bump();\n print(k.n);\n print(k.m);`), expected: "11\n2" },
    { name: "struct: returned from a function",
      source: `struct V {\n    var x: int;\n}\nfunction mk(int x) { return V { x: x }; }\n` + main(`var V v = mk(7);\n print(v.x);`), expected: "7"  },
    { name: "struct: method call on a returned struct",
      source: `struct P {\n    var x: int;\n    var y: int;\n    fn sum() { return this.x + this.y; }\n}\nfunction mk(int a) { return P { x: a, y: a * 2 }; }\n` +
              main(`var P p = mk(5);\n print(p.sum());\n p.y = 1;\n print(p.sum());`), expected: "15\n6" },
    { name: "struct: annotation naming an unknown struct is an error",
      source: `function mk() { return 1; }\n` + main(`var Nope n = mk();\n print(n.x);`), shouldError: true },
    { name: "struct: unknown field is an error",
      source: `struct S {\n    var a: int;\n}\n` + main(`var s = S { a: 1 };\n print(s.b);`), shouldError: true },
    { name: "struct: unknown method is an error",
      source: `struct S {\n    var a: int;\n    fn f() { return 1; }\n}\n` + main(`var s = S { a: 1 };\n print(s.g());`), shouldError: true },

    // ── Imports ──────────────────────────────────────────────────────────

    { name: "import: local header",
      source: `import util;\n` + main(`print(triple(5));`),
      files: { "headers/util.l": `function triple(int x) { return x * 3; }\n` }, expected: "15" },
    { name: "import: header importing another header",
      source: `import a;\n` + main(`print(fa());`),
      files: { "headers/a.l": `import b;\nfunction fa() { return fb() + 1; }\n`, "headers/b.l": `function fb() { return 41; }\n` }, expected: "42" },
    { name: "import: header importing a stdlib module",
      source: `import a;\n` + main(`print(fa());`),
      files: { "headers/a.l": `import math;\nfunction fa() { return math_max(3, 9); }\n` }, expected: "9" },
    { name: "import: main file does not import a file next to it",
      source: `import b;\n` + main(`print(fb());`),
      files: { "b.l": `function fb() { return 1; }\n` }, shouldError: true, errorMatch: /Cannot find module/ },
    { name: "import: same module twice is deduplicated",
      source: `import util;\nimport util;\n` + main(`print(triple(2));`),
      files: { "headers/util.l": `function triple(int x) { return x * 3; }\n` }, expected: "6" },
    { name: "import: local header shadows stdlib module of the same name",
      source: `import math;\n` + main(`print(mine());`),
      files: { "headers/math.l": `function mine() { return 5; }\n` }, expected: "5" },
    { name: "import: missing module is an error",
      source: `import doesnotexist;\n` + main(`print(1);`), shouldError: true, errorMatch: /Cannot find module/ },
    { name: "import: @path from the main file's folder",
      source: `import @arch/gdt;\n` + main(`print(gdt_count());`),
      files: { "arch/gdt.l": `function gdt_count() { return 5; }\n` }, expected: "5" },
    { name: "import: @name for a file next to the main file",
      source: `import @util;\n` + main(`print(triple(4));`),
      files: { "util.l": `function triple(int x) { return x * 3; }\n` }, expected: "12" },
    { name: "import: @path inside a subfolder is still from the main file's folder",
      source: `import @arch/gdt;\n` + main(`print(gdt_count());`),
      files: { "arch/gdt.l": `import @lib/mem;\nfunction gdt_count() { return mem_size() + 1; }\n`,
               "lib/mem.l": `function mem_size() { return 8; }\n` }, expected: "9" },
    { name: "import: @path in a header",
      source: `import a;\n` + main(`print(fa());`),
      files: { "headers/a.l": `import @lib/mem;\nfunction fa() { return mem_size() * 2; }\n`,
               "lib/mem.l": `function mem_size() { return 8; }\n` }, expected: "16" },
    { name: "import: @path and bare name for the same file are deduplicated",
      source: `import util;\nimport @headers/util;\n` + main(`print(triple(3));`),
      files: { "headers/util.l": `function triple(int x) { return x * 3; }\n` }, expected: "9" },
    { name: "import: two @paths reaching the same file are deduplicated",
      source: `import @arch/gdt;\nimport @lib/mem;\n` + main(`print(gdt_count());`),
      files: { "arch/gdt.l": `import @lib/mem;\nfunction gdt_count() { return mem_size() + 1; }\n`,
               "lib/mem.l": `function mem_size() { return 8; }\n` }, expected: "9" },
    { name: "import: @path not next to the main file is found in a folder above it",
      source: `import @lib/mem;\n` + main(`print(mem_size());`), mainPath: "drivers/main.l",
      files: { "lib/mem.l": `function mem_size() { return 8; }\n` }, expected: "8" },
    { name: "import: @path from the main file's folder wins over a folder above it",
      source: `import @lib/mem;\n` + main(`print(mem_size());`),
      mainPath: "drivers/main.l",
      files: { "drivers/lib/mem.l": `function mem_size() { return 1; }\n`, "lib/mem.l": `function mem_size() { return 2; }\n` }, expected: "1" },
    { name: "import: @path does not look in headers/ or stdlib/",
      source: `import @math;\n` + main(`print(1);`), shouldError: true, errorMatch: /Cannot find module '@math'/ },
    { name: "import: missing @path is an error",
      source: `import @arch/nothere;\n` + main(`print(1);`), shouldError: true, errorMatch: /Cannot find module '@arch\/nothere'/ },
    { name: "import: error in an @path file is reported on the import",
      source: `import @arch/bad;\n` + main(`print(1);`),
      files: { "arch/bad.l": `function b() { var int q = "x"; return q; }\n` }, shouldError: true, errorMatch: /1:1: in arch\/bad\.l at 1:/ },

    // ── Inline assembly ──────────────────────────────────────────────────

    { name: "asm: multi-line block",
      source: main(`asm {\n nop\n nop\n }\n print(1);`), expected: "1" },

    // ── Built-ins ────────────────────────────────────────────────────────

    { name: "builtin: print float",
      source: main(`print(2.5);\n print(-0.125);`), expected: "2.5\n-0.125" },
    { name: "builtin: input",
      source: main(`var a = input();\n var b = input();\n print(a * b);`), stdin: "6\n7\n", expected: "42" },
    { name: "builtin: input negative number used in arithmetic",
      source: main(`var a = input();\n var int big = a * 1000000;\n if (big < 0) { print(1); } else { print(0); }`),
      stdin: "-5\n", expected: "1" },
    { name: "builtin: input above 2^31",
      source: main(`var a = input();\n print(a / 1000);`), stdin: "5000000000\n", expected: "5000000" },
    { name: "builtin: inputstr",
      source: main(`var string s = inputstr();\n print(len(s));\n print(s + "!");`), stdin: "hello\n", expected: "5\nhello!" },
    { name: "builtin: strtoint/inttostr round trip",
      source: main(`var string s = inttostr(12345);\n print(strtoint(s) + 1);`), expected: "12346" },

    // ── Floats ───────────────────────────────────────────────────────────

    { name: "float: arithmetic",
      source: main(`var a = 1.5;\n var b = 0.25;\n print(a + b);\n print(a - b);\n print(a * b);\n print(a / b);`),
      expected: "1.75\n1.25\n0.375\n6" },
    { name: "float: all comparisons",
      source: main(`var a = 1.5;\n var b = 2.5;\n print(a < b);\n print(a <= b);\n print(a > b);\n print(a >= b);\n print(a == b);\n print(a != b);`),
      expected: "true\ntrue\nfalse\nfalse\nfalse\ntrue" },
    { name: "float: negation of a variable",
      source: main(`var a = 2.5;\n var b = -a;\n print(b);`), expected: "-2.5" },
    { name: "float: compound assignment",
      source: main(`var x = 1.0;\n x += 0.5;\n x *= 4.0;\n x -= 1.0;\n x /= 2.0;\n print(x);`), expected: "2.5" },
    { name: "float: accumulate in a loop",
      source: main(`var s = 0.0;\n var i = 0;\n while (i < 4) {\n s = s + 0.5;\n i++;\n }\n print(s);`), expected: "2" },
    { name: "types: float + int converts the int",
      source: main(`var f = 1.5;\n var n = 2;\n print(f + n);\n print(n + f);`), expected: "3.5\n3.5" },
    { name: "types: int and float mixed in -, *, /",
      source: main(`var f = 4.0;\n var n = 10;\n print(n / f);\n print(n * 0.5);\n print(f - n);`), expected: "2.5\n5\n-6" },
    { name: "types: float compared with an int",
      source: main(`var x = -0.5;\n print(x < 0);\n print(x > 0);\n var n = 2;\n print(n == 2.0);`), expected: "true\nfalse\ntrue" },
    { name: "types: string + int is an error",
      source: main(`var string s = "a";\n var n = 2;\n print(s + n);`), shouldError: true, errorMatch: /can't use '\+' on string and int/ },
    { name: "types: string == int is an error",
      source: main(`var string s = "a";\n print(s == 3);`), shouldError: true, errorMatch: /can't use '==' on string and int/ },
    { name: "string: ordering compares alphabetically",
      source: main(`var string s = "apple";\n var string u = "banana";\n print(s < u);\n print(s > u);\n print(s <= "apple");\n print(u >= "cherry");`), expected: "true\nfalse\ntrue\nfalse" },
    { name: "types: % on a float is an error",
      source: main(`var f = 5.5;\n print(f % 2);`), shouldError: true, errorMatch: /use math_fmod/ },
    { name: "types: array in arithmetic is an error",
      source: main(`var int[] a = [1];\n print(a + 1);`), shouldError: true, errorMatch: /can't use '\+' on int\[\] and int/ },

    // ── Memory management ────────────────────────────────────────────────

    { name: "memory: strings allocated in a while loop",
      source: main(`var i = 0;\n while (i < 2000) {\n var string s = inttostr(i) + "x";\n i++;\n }\n print(1);`), expected: "1", memcheck: true },
    { name: "memory: arrays allocated in a while loop",
      source: main(`var i = 0;\n while (i < 2000) {\n var int[] a = new int[100];\n a[99] = i;\n i++;\n }\n print(1);`), expected: "1", memcheck: true },
    { name: "memory: 2D array freed",
      source: main(`var int[][] m = new int[10][10];\n m[9][9] = 1;\n print(m[9][9]);`), expected: "1", memcheck: true },
    { name: "memory: returned string is not freed by the callee",
      source: `function mk(int n) {\n    var string s = inttostr(n) + "!";\n    return s;\n}\n` + main(`var string a = mk(1);\n var string b = mk(2);\n print(a + b);`),
      expected: "1!2!", memcheck: true },
    { name: "memory: function returning a string literal",
      source: `function name() { return "lit"; }\n` + main(`var string s = name();\n print(s);`), expected: "lit", memcheck: true },
    { name: "memory: function returning its string parameter",
      source: `function same(string s) { return s; }\n` + main(`var string a = inttostr(5);\n var string b = same(a);\n print(b);`),
      expected: "5", memcheck: true },
    { name: "memory: heap string assigned only in an untaken branch",
      source: `function maybe(int c) {\n    if (c) {\n        var string s = inttostr(c);\n        print(s);\n    }\n    return 0;\n}\n` + main(`maybe(0);\n maybe(3);`),
      expected: "3", memcheck: true },
    { name: "memory: string allocated conditionally inside a loop",
      source: main(`var i = 0;\n while (i < 4) {\n if (i % 2 == 0) {\n var string s = inttostr(i);\n print(s);\n }\n i++;\n }`),
      expected: "0\n2", memcheck: true },
    { name: "memory: array allocated conditionally inside a loop",
      source: main(`var i = 0;\n var t = 0;\n while (i < 5) {\n if (i != 2) {\n var int[] a = new int[3];\n a[1] = i;\n t += a[1];\n }\n i++;\n }\n print(t);`),
      expected: "8", memcheck: true },
    { name: "memory: 2D array allocated conditionally inside a loop",
      source: main(`var i = 0;\n while (i < 3) {\n if (i == 1) {\n var int[][] m = new int[2][2];\n m[1][1] = 7;\n print(m[1][1]);\n }\n i++;\n }`),
      expected: "7", memcheck: true },
    { name: "memory: different heap value returned on each path",
      source: `function pick(int c) {\n    if (c) {\n        var string a = inttostr(1);\n        return a;\n    }\n    var string b = inttostr(2);\n    return b;\n}\n` + main(`print(pick(0));\n print(pick(1));`),
      expected: "2\n1", memcheck: true },
    { name: "memory: ownership transfer by assignment",
      source: main(`var string a = inttostr(7);\n var string b = a;\n print(b);`), expected: "7", memcheck: true },
    { name: "memory: heap array reassigned in a while loop",
      source: main(`var int[] a = new int[1];\n var i = 0;\n while (i < 3) {\n a = new int[i + 1];\n a[i] = i;\n i++;\n }\n var int[] other = new int[3];\n var k = 2;\n other[k] = 99;\n print(a[k]);`),
      expected: "2", memcheck: true },
    { name: "memory: continue in a loop that allocates",
      source: main(`var i = 0;\n var n = 0;\n while (i < 10) {\n var string s = inttostr(i);\n i++;\n if (i % 2 == 0) { continue; }\n n += len(s);\n }\n print(n);`),
      expected: "5", memcheck: true },
    { name: "memory: break in a loop that allocates",
      source: main(`var i = 0;\n while (true) {\n var string s = inttostr(i) + "!";\n if (i == 3) {\n print(s);\n break;\n }\n i++;\n }`),
      expected: "3!", memcheck: true },
    { name: "memory: declared in an outer loop, reassigned in an inner loop",
      source: main(`var i = 0;\n while (i < 3) {\n var string s = "";\n var j = 0;\n while (j < 3) {\n s = s + inttostr(j);\n j++;\n }\n print(s);\n i++;\n }`),
      expected: "012\n012\n012", memcheck: true },
    { name: "memory: string parameter reassigned in a loop",
      source: `function repeat(string s, int n) {\n    var i = 1;\n    while (i < n) {\n        s = s + "x";\n        i++;\n    }\n    return len(s);\n}\n` + main(`print(repeat("ab", 4));`),
      expected: "5", memcheck: true },
    { name: "memory: global string reassigned in a loop",
      source: `var string G = "";\nfunction build() {\n    var i = 0;\n    while (i < 3) {\n        G = G + "g";\n        i++;\n    }\n    return 0;\n}\n` + main(`build();\n print(G);`),
      expected: "ggg", memcheck: true },
    { name: "memory: return from inside a loop that allocates",
      source: `function find() {\n    var i = 0;\n    while (i < 10) {\n        var string s = inttostr(i);\n        if (i == 4) { return i; }\n        i++;\n    }\n    return -1;\n}\n` + main(`print(find());`),
      expected: "4", memcheck: true },
    { name: "memory: struct instances in a loop",
      source: `struct P {\n    var x: int;\n}\n` + main(`var i = 0;\n var s = 0;\n while (i < 100) {\n var p = P { x: i };\n s += p.x;\n i++;\n }\n print(s);`),
      expected: "4950", memcheck: true },

    { name: "memory: string literal returned from a function called in a while loop",
      source: `function name() { return "lit"; }\n` + main(`var i = 0;\n while (i < 3) {\n var string s = name();\n print(s);\n i++;\n }`),
      expected: "lit\nlit\nlit", memcheck: true},
    { name: "memory: string parameter returned from a function called in a while loop",
      source: `function same(string s) {\n    var string r = s;\n    return r;\n}\n` + main(`var string a = inttostr(5);\n var i = 0;\n while (i < 3) {\n var string b = same(a);\n print(b);\n i++;\n }`),
      expected: "5\n5\n5", memcheck: true},
    { name: "memory: string copied out of a loop-local variable outlives the loop",
      source: main(`var string b = "";\n var i = 0;\n while (i < 3) {\n var string a = inttostr(i);\n b = a;\n i++;\n }\n print(b);`),
      expected: "2", memcheck: true },
    { name: "memory: string variable copied from another is independent of it",
      source: main(`var string a = inttostr(7);\n var string b = a;\n a = inttostr(8);\n print(a);\n print(b);`),
      expected: "8\n7", memcheck: true },
    { name: "memory: string variable from a literal, reassigned in a loop that never runs",
      source: main(`var string s = "x";\n var i = 0;\n while (i < 0) {\n s = s + "y";\n i++;\n }\n print(s);`),
      expected: "x", memcheck: true },
    { name: "memory: reassigned string parameter, loop never runs",
      source: `function repeat(string s, int n) {\n    var i = 1;\n    while (i < n) {\n        s = s + "x";\n        i++;\n    }\n    return len(s);\n}\n` + main(`print(repeat("ab", 1));`),
      expected: "2", memcheck: true },
    { name: "memory: reassigned string parameter, caller's string still usable",
      source: `function repeat(string s, int n) {\n    var i = 1;\n    while (i < n) {\n        s = s + "x";\n        i++;\n    }\n    return len(s);\n}\n` + main(`var string a = inttostr(12);\n print(repeat(a, 4));\n print(a);`),
      expected: "5\n12", memcheck: true },
    { name: "memory: old string freed when overwritten in a loop (no leak)",
      source: main(`var i = 0;\n while (i < 2) {\n var string s = "";\n var j = 0;\n while (j < 5) {\n s = s + inttostr(j);\n j++;\n }\n print(s);\n i++;\n }`),
      expected: "01234\n01234", memcheck: true, leaks: true },
    { name: "memory: string overwritten only on one branch",
      source: `function pick(int c) {\n    var string s = inttostr(1);\n    if (c) {\n        s = inttostr(2);\n    }\n    print(s);\n    return 0;\n}\n` + main(`pick(0);\n pick(1);`),
      expected: "1\n2", memcheck: true },
    { name: "memory: array variable reassigned after being stored in another array",
      source: main(`var int[][] m = new int[2][3];\n var int[] row = new int[3];\n row[0] = 5;\n m[0] = row;\n row = new int[3];\n row[0] = 6;\n m[1] = row;\n print(m[0][0]);\n print(m[1][0]);`),
      expected: "5\n6", memcheck: true },
    { name: "memory: string variable reassigned after being stored in a struct field",
      source: `struct P {\n    var name: string;\n}\n` + main(`var p = P { name: "a" };\n var string s = inttostr(1);\n p.name = s;\n s = s + "x";\n print(p.name);\n print(s);`),
      expected: "1\n1x", memcheck: true },
    { name: "memory: loop-local string stored in a struct field outlives the loop",
      source: `struct P {\n    var name: string;\n}\n` + main(`var p = P { name: "a" };\n var i = 0;\n while (i < 3) {\n var string s = inttostr(i);\n p.name = s;\n i++;\n }\n print(p.name);`),
      expected: "2", memcheck: true },
    { name: "memory: nested for-in inside a loop does not free the iterated array",
      source: main(`var int[] b = [10, 20];\n var i = 0;\n while (i < 3) {\n for (y in b) { print(y + i); }\n i++;\n }`),
      expected: "10\n20\n11\n21\n12\n22", memcheck: true },

    // ── Copy propagation ─────────────────────────────────────────────────

    { name: "copyprop: copy of a parameter keeps its value after the parameter changes",
      source: `function g(int a) {\n    var b = a;\n    a = 5;\n    print(b + 0);\n    return 0;\n}\n` + main(`g(1);`), expected: "1" },
    { name: "copyprop: copy of a variable keeps its value after the variable changes",
      source: main(`var int a = input();\n if (a > 0) { print(0); }\n var b = a;\n a = 5;\n print(b + 0);`), stdin: "1\n", expected: "0\n1" },
    { name: "copyprop: postfix increment as a call argument",
      source: `function show(int x) {\n    print(x);\n    return 0;\n}\n` + main(`var a = 1;\n show(a++);\n print(a);`), expected: "1\n2" },
    { name: "copyprop: postfix increment as an array index",
      source: main(`var int[] a = [10, 20, 30];\n var i = 0;\n print(a[i++]);\n print(i);`), expected: "10\n1" },

    // ── Calls: argument conversion ───────────────────────────────────────

    { name: "call: int argument to a float parameter is converted",
      source: `import math;\n` + main(`print(math_sqrt(4));`), expected: "2" },
    { name: "call: int variable to a float parameter is converted",
      source: `function half(float x) { return x / 2.0; }\n` + main(`var n = 5;\n print(half(n));`), expected: "2.5" },

    { name: "call: float argument to an int parameter is truncated",
      source: `function twice(int n) { return n * 2; }\n` + main(`print(twice(3.9));\n print(twice(-3.9));`), expected: "6\n-6" },
    { name: "call: stdlib float parameter given an int",
      source: `import math;\n` + main(`print(math_toint(7));\n print(math_floor(-3));`), expected: "7\n-3" },
    { name: "call: several converted arguments in one call",
      source: `function f(float a, int b, float c) {\n    var int ai = a * 10.0;\n    var int ci = c * 10.0;\n    return ai + b * 100 + ci * 1000;\n}\n` + main(`print(f(1, 2.7, 3));`),
      expected: "30210" },

    // ── More built-ins ───────────────────────────────────────────────────

    { name: "builtin: inputstr reads a whole line",
      source: main(`var string s = inputstr();\n print(s);`), stdin: "hello world\n", expected: "hello world", memcheck: true, leaks: true },
    { name: "builtin: inputstr after input reads the next line",
      source: main(`var n = input();\n var string s = inputstr();\n print(n + 1);\n print(s);`), stdin: "12\nhello world\n", expected: "13\nhello world", memcheck: true },
    { name: "builtin: inputstr keeps spaces and reads an empty line as empty",
      source: main(`var string a = inputstr();\n var string b = inputstr();\n var string c = inputstr();\n print(len(a));\n print(len(b));\n print(c + "|");`),
      stdin: "one\n\n  two  \n", expected: "3\n0\n  two  |", memcheck: true },
    { name: "builtin: two input() calls on one line",
      source: main(`var a = input();\n var b = input();\n print(a + b);`), stdin: "3 4\n", expected: "7" },
    { name: "builtin: inputstr at end of input is empty",
      source: main(`var string s = inputstr();\n print(len(s));`), stdin: "", expected: "0", memcheck: true },

    // ── Memory: leaks ────────────────────────────────────────────────────

    { name: "memory: function-level heap string is freed (no leak)",
      source: main(`var string s = inttostr(5);\n print(s);`), expected: "5", memcheck: true, leaks: true },
    { name: "memory: function-level heap array is freed (no leak)",
      source: main(`var int[] a = new int[4];\n a[0] = 1;\n print(a[0]);`), expected: "1", memcheck: true, leaks: true },
    { name: "memory: parameter reassigned in a function, no leak",
      source: `function repeat(string s, int n) {\n    var i = 1;\n    while (i < n) {\n        s = s + "x";\n        i++;\n    }\n    return len(s);\n}\n` + main(`print(repeat("ab", 4));`),
      expected: "5", memcheck: true, leaks: true },
    { name: "memory: returned string freed by the caller (no leak)",
      source: `function name() { return "lit"; }\n` + main(`var string s = name();\n print(s);`), expected: "lit", memcheck: true, leaks: true },
    { name: "memory: array returned from a function is freed by the caller (no leak)",
      source: `function make() {\n    var int[] a = new int[3];\n    return a;\n}\n` + main(`var int[] r = make();\n print(r[0]);`),
      expected: "0", memcheck: true, leaks: true },
    { name: "memory: struct and tuple returned from a function are freed by the caller (no leak)",
      source: `struct P {\n    var x: int;\n}\nfunction mk(int a) { return P { x: a }; }\nfunction pair(int a) { return (a, a + 1); }\n` + main(`var P p = mk(3);\n var t = pair(4);\n print(p.x + t.1);`),
      expected: "8", memcheck: true, leaks: true },
    { name: "memory: array returned through a chain of calls is freed (no leak)",
      source: `function chain() { return inner(); }\nfunction inner() {\n    var int[] x = [4, 5];\n    return x;\n}\n` + main(`var int[] r = chain();\n print(r[1]);`),
      expected: "5", memcheck: true, leaks: true },
    { name: "memory: array parameter returned is not freed by the caller",
      source: `function same(int[] a) { return a; }\nfunction alias(int[] a) {\n    var int[] b = a;\n    return b;\n}\n` + main(`var int[] a = [1, 2];\n var int[] r1 = same(a);\n var int[] r2 = alias(a);\n print(r1[0] + r2[1] + a[0]);`),
      expected: "4", memcheck: true },
    { name: "memory: function returning a new array on one path and its parameter on another",
      source: `function mixed(int[] a, int c) {\n    if (c == 1) { return new int[2]; }\n    return a;\n}\n` + main(`var int[] a = [7, 8];\n var int[] r = mixed(a, 0);\n print(r[0] + a[1]);`),
      expected: "15", memcheck: true },
    { name: "memory: string field freed with its struct (no leak)",
      source: `struct P {\n    var name: string;\n}\n` + main(`var p = P { name: inttostr(5) };\n print(p.name);`),
      expected: "5", memcheck: true, leaks: true },
    { name: "memory: struct string field overwritten (no leak)",
      source: `struct P {\n    var name: string;\n}\n` + main(`var p = P { name: inttostr(1) };\n p.name = inttostr(2);\n p.name = p.name + "!";\n print(p.name);`),
      expected: "2!", memcheck: true, leaks: true },
    { name: "memory: structs with string fields created in a loop (no leak)",
      source: `struct P {\n    var name: string;\n    var n: int;\n}\n` + main(`var i = 0;\n while (i < 3) {\n var q = P { name: inttostr(i), n: i };\n q.name = "x";\n i++;\n }\n print(i);`),
      expected: "3", memcheck: true, leaks: true },
    { name: "memory: struct literal leaving a string field unset",
      source: `struct P {\n    var name: string;\n    var n: int;\n}\n` + main(`var i = 0;\n while (i < 2) {\n if (i == 1) {\n var r = P { n: 4 };\n print(r.n);\n }\n i++;\n }`),
      expected: "4", memcheck: true, leaks: true },
    { name: "memory: inherited string fields freed with the child struct (no leak)",
      source: `struct Animal {\n    var name: string;\n    fn speak() { return 0; }\n}\nstruct Dog extends Animal {\n    var breed: string;\n    overrides {\n        fn speak() { return 1; }\n    }\n}\n` + main(`var d = Dog { name: "rex", breed: inttostr(9) };\n d.breed = "lab";\n print(d.name);\n print(d.breed);\n print(d.speak());`),
      expected: "rex\nlab\n1", memcheck: true, leaks: true },
    { name: "memory: tuple with string elements (no leak)",
      source: main(`var t = (inttostr(7), 3, "lit");\n print(t.1);`), expected: "3", memcheck: true, leaks: true },
    { name: "memory: loop variable freed when the loop exits by break (no leak)",
      source: main(`var i = 0;\n while (true) {\n var string s = inttostr(i) + "!";\n if (i == 3) {\n print(s);\n break;\n }\n i++;\n }`),
      expected: "3!", memcheck: true, leaks: true },
    { name: "memory: allocation after continue in a while loop (no leak)",
      source: main(`var j = 0;\n while (j < 4) {\n j++;\n if (j % 2 == 0) { continue; }\n var string t = inttostr(j) + "!";\n print(t);\n }`),
      expected: "1!\n3!", memcheck: true, leaks: true },
    { name: "memory: return from a loop that has a continue (no leak)",
      source: `function find() {\n    var i = 0;\n    while (i < 10) {\n        i++;\n        if (i % 2 == 0) { continue; }\n        var string s = inttostr(i);\n        if (i == 7) { return len(s); }\n    }\n    return -1;\n}\n` + main(`print(find());`),
      expected: "1", memcheck: true, leaks: true },
    { name: "memory: break out of a for-in loop that allocates (no leak)",
      source: main(`var int[] a = [1, 2, 3, 4];\n for (x in a) {\n if (x == 3) { break; }\n var string u = inttostr(x);\n print(u);\n }`),
      expected: "1\n2", memcheck: true, leaks: true },
    { name: "memory: array stored over an existing row frees the old row (no leak)",
      source: main(`var int[][] m = new int[2][3];\n var int[] row = new int[3];\n row[0] = 5;\n m[0] = row;\n print(m[0][0]);`),
      expected: "5", memcheck: true, leaks: true },
    { name: "memory: array slot overwritten repeatedly in a loop (no leak)",
      source: main(`var int[][] m = new int[2][3];\n var i = 0;\n while (i < 5) {\n m[1] = new int[3];\n m[1][0] = i;\n i++;\n }\n print(m[1][0]);`),
      expected: "4", memcheck: true, leaks: true },
    { name: "move: using an array after storing it into another array is an error",
      source: main(`var int[][] m = new int[2][3];\n var int[] row = new int[3];\n m[0] = row;\n var i = 0;\n while (i < 2) {\n row[i] = 7;\n i++;\n }\n row = new int[3];\n print(m[0][1]);`),
      shouldError: true, errorMatch: /was stored into an array or struct/ },
    { name: "move: storing the same array twice is an error",
      source: main(`var int[][] m = new int[2][3];\n var int[] row = new int[3];\n m[0] = row;\n m[1] = row;`),
      shouldError: true, errorMatch: /was stored into an array or struct/ },
    { name: "move: array stored in one branch, used after the if, is an error",
      source: main(`var int[][] m = new int[2][3];\n var int[] row = new int[3];\n var c = 1;\n if (c == 1) {\n m[0] = row;\n }\n print(row[0]);`),
      shouldError: true, errorMatch: /was stored into an array or struct/ },
    { name: "move: array stored at the end of a loop body, used at the start of the next iteration, is an error",
      source: main(`var int[][] m = new int[2][3];\n var int[] row = new int[3];\n var i = 0;\n while (i < 2) {\n row[0] = i;\n m[i] = row;\n i++;\n }`),
      shouldError: true, errorMatch: /was stored into an array or struct/ },
    { name: "move: array passed to a function after being stored is an error",
      source: `function first(int[] a) { return a[0]; }\n` + main(`var int[][] m = new int[2][3];\n var int[] row = new int[3];\n m[0] = row;\n print(first(row));`),
      shouldError: true, errorMatch: /was stored into an array or struct/ },
    { name: "move: using an array after putting it in a tuple is an error",
      source: main(`var int[] row = new int[3];\n var t = (row, 1);\n print(row[0]);`),
      shouldError: true, errorMatch: /was stored into an array or struct/ },
    { name: "move: array declared inside a loop and stored each iteration",
      source: main(`var int[][] m = new int[2][3];\n var i = 0;\n while (i < 2) {\n var int[] row = new int[3];\n row[0] = i + 5;\n m[i] = row;\n i++;\n }\n print(m[1][0]);`),
      expected: "6", memcheck: true },
    { name: "move: array reassigned in every branch after being stored can be used",
      source: main(`var int[][] m = new int[2][3];\n var int[] row = new int[3];\n var c = 1;\n if (c == 1) {\n m[0] = row;\n row = new int[3];\n } else {\n m[1] = row;\n row = new int[3];\n }\n row[0] = 4;\n print(row[0]);`),
      expected: "4", memcheck: true },
    { name: "move: a string stored into a struct field is copied, not moved",
      source: `struct P {\n    var name: string;\n}\n` + main(`var p = P { name: "a" };\n var string s = inttostr(3);\n p.name = s;\n print(s);\n print(p.name);`),
      expected: "3\n3", memcheck: true },
    { name: "memory: string built in a C-style for loop (no leak)",
      source: main(`var string s = "";\n for (var int i = 0; i < 5; i++) {\n s = s + inttostr(i);\n }\n print(s);`),
      expected: "01234", memcheck: true, leaks: true },
    { name: "memory: string built in a for-in loop (no leak)",
      source: main(`var int[] a = [1, 2, 3];\n var string s = "";\n for (x in a) {\n s = s + inttostr(x);\n }\n print(s);`),
      expected: "123", memcheck: true, leaks: true },
    { name: "memory: global string reassigned in a loop (no leak)",
      source: `var string G = "";\nfunction build() {\n    var i = 0;\n    while (i < 3) {\n        G = G + "g";\n        i++;\n    }\n    return 0;\n}\n` + main(`build();\n print(G);`),
      expected: "ggg", memcheck: true, leaks: true },
    { name: "memory: global string set from a parameter and a local (no leak)",
      source: `var string G = "a";\nfunction setg(string s) {\n    G = s;\n    return 0;\n}\n` + main(`setg("zz");\n var string loc = inttostr(5);\n setg(loc);\n G = G + "!";\n print(loc);\n print(G);`),
      expected: "5\n5!", memcheck: true, leaks: true },
    { name: "memory: global array initialiser is not reported as leaked",
      source: `var int[] A = [9, 8];\n` + main(`print(A[1]);`), expected: "8", memcheck: true, leaks: true },
    { name: "memory: global array reassigned frees the old array (no leak)",
      source: `var int[] A = [1, 2];\n` + main(`A = new int[3];\n A[0] = 4;\n print(A[0]);`), expected: "4", memcheck: true, leaks: true },

    // ── Globals: a reassigned global's old value is freed, so nothing may still point at it ──
    { name: "global: local copied from a global is stale after the global is reassigned",
      source: `var int[] G = [1, 2];\n` + main(`var int[] a = G;\n G = new int[3];\n print(a[0]);`), shouldError: true, errorMatch: /refers to G's value, which may have been freed/ },
    { name: "global: local copied from a global is stale after a call that reassigns it",
      source: `var int[] G = [1, 2];\nfunction reset() {\n    G = new int[4];\n    return 0;\n}\n` + main(`var int[] a = G;\n reset();\n print(a[0]);`), shouldError: true, errorMatch: /refers to G's value, which may have been freed/ },
    { name: "global: local copied from a global on one branch is stale after the if",
      source: `var int[] G = [1, 2];\n` + main(`var int[] a = new int[2];\n var c = 1;\n if (c == 1) {\n a = G;\n }\n G = new int[3];\n print(a[0]);`), shouldError: true, errorMatch: /refers to G's value, which may have been freed/ },
    { name: "global: passing a global to a function that reassigns it is an error",
      source: `var int[] G = [1, 2];\nfunction f(int[] p) {\n    G = new int[4];\n    return p[0];\n}\n` + main(`print(f(G));`), shouldError: true, errorMatch: /may reassign G/ },
    { name: "global: a global can't be given another global's value",
      source: `var int[] G = [1, 2];\nvar int[] H = [3];\n` + main(`G = H;`), shouldError: true, errorMatch: /can only be given a new value/ },
    { name: "global: a global can't be given a parameter's value",
      source: `var int[] G = [1, 2];\nfunction set(int[] p) {\n    G = p;\n    return 0;\n}\n` + main(`set(new int[2]);`), shouldError: true, errorMatch: /can only be given a new value/ },
    { name: "global: a global can't be given a call result that may be an argument",
      source: `var int[] G = [1, 2];\nfunction same(int[] a) { return a; }\n` + main(`var int[] x = new int[2];\n G = same(x);`), shouldError: true, errorMatch: /can only be given a new value/ },
    { name: "global: storing a global in an array is an error",
      source: `var int[] G = [1, 2];\n` + main(`var int[][] m = new int[2][2];\n m[0] = G;`), shouldError: true, errorMatch: /holds a global's value/ },
    { name: "global: returning a global is an error",
      source: `var int[] G = [1, 2];\nfunction glob() { return G; }\n` + main(`print(glob()[0]);`), shouldError: true, errorMatch: /can't return a global's value/ },
    { name: "global: reassigning a global inside a for-in over it is an error",
      source: `var int[] G = [1, 2];\n` + main(`for (x in G) {\n G = new int[1];\n }`), shouldError: true, errorMatch: /for-in loop over it/ },
    { name: "global: local copied from a global, then given its own array",
      source: `var int[] G = [1, 2];\n` + main(`var int[] a = G;\n G = new int[3];\n a = new int[2];\n a[0] = 5;\n print(a[0] + G[0]);`), expected: "5", memcheck: true, leaks: true },
    { name: "global: a local's array moved into a global in another function",
      source: `var int[] G = [1, 2];\nfunction set() {\n    var int[] a = new int[4];\n    a[3] = 9;\n    G = a;\n    return 0;\n}\n` + main(`set();\n print(G[3]);\n set();\n print(G.len());`), expected: "9\n4", memcheck: true, leaks: true },
    { name: "global: using the moved local afterwards is an error",
      source: `var int[] G = [1, 2];\n` + main(`var int[] a = new int[3];\n G = a;\n print(a[0]);`), shouldError: true, errorMatch: /was stored into/ },
    { name: "global: a global given a fresh call result, and copied in a loop",
      source: `var int[] G = [1, 2];\nfunction mk() { return new int[5]; }\n` + main(`G = mk();\n var i = 0;\n while (i < 3) {\n var int[] a = G;\n if (i == 1) { a = new int[4]; }\n print(a.len());\n i++;\n }`), expected: "5\n4\n5", memcheck: true, leaks: true },
    { name: "memory: local copied from a struct's array field, then given its own array",
      source: `struct D {\n    var tags: int[];\n}\n` + main(`var d = D { tags: new int[3] };\n var int[] x = d.tags;\n x = new int[2];\n print(x.len());\n var int[] y = d.tags;\n print(y.len());`), expected: "2\n3", memcheck: true, leaks: true },

    // ── Type checking ────────────────────────────────────────────────────

    { name: "types: variable initialised from a call can be reassigned",
      source: `function one() { return 1; }\n` + main(`var x = one();\n x = 2;\n print(x);`), expected: "2" },
    { name: "types: variable initialised from input() can be reassigned",
      source: main(`var a = input();\n a = 5;\n print(a);`), stdin: "4\n", expected: "5" },
    { name: "types: constant index checked against a reassigned array's size",
      source: main(`var int[] a = new int[1];\n a = new int[3];\n a[2] = 7;\n print(a[2]);`), expected: "7" },
    { name: "types: constant index equal to the size is a compile error",
      source: main(`var int[] a = [1, 2, 3];\n print(a[3]);`), shouldError: true },

    // ── Chained access: .field, [i], .len(), .method() on any expression ──

    { name: "chain: index into a struct's array field",
      source: lines("struct D {", "    var tags: int[];", "}") + "\n" + main(lines("var d = D { tags: [7, 8, 9] };", "print(d.tags[1]);", "print(d.tags.len());")),
      expected: "8\n3", memcheck: true, leaks: true },
    { name: "chain: assign into a struct's array field",
      source: lines("struct D {", "    var tags: int[];", "}") + "\n" + main(lines("var d = D { tags: [1, 2] };", "d.tags[1] = 42;", "d.tags[0] += 5;", "print(d.tags[0] + d.tags[1]);")),
      expected: "48", memcheck: true, leaks: true },
    { name: "chain: nested struct field read and write",
      source: lines("struct P {", "    var x: int;", "}", "struct Box {", "    var inner: P;", "}") + "\n" + main(lines("var b = Box { inner: P { x: 3 } };", "b.inner.x = 9;", "print(b.inner.x);")),
      expected: "9", memcheck: true, leaks: true },
    { name: "chain: method called on a nested struct",
      source: lines("struct P {", "    var x: int;", "    fn twice() { return this.x * 2; }", "}", "struct Box {", "    var inner: P;", "}") + "\n" + main(lines("var b = Box { inner: P { x: 21 } };", "print(b.inner.twice());")),
      expected: "42", memcheck: true, leaks: true },
    { name: "chain: field of a struct returned by a call",
      source: lines("struct P {", "    var x: int;", "}", "function mk(int n) { return P { x: n }; }") + "\n" + main(lines("print(mk(4).x);", "print(mk(5).x + mk(6).x);")),
      expected: "4\n11", memcheck: true, leaks: true },
    { name: "chain: index and len of an array returned by a call",
      source: lines("function arr() { return [1, 2, 3]; }") + "\n" + main(lines("print(arr()[2]);", "print(arr().len());")),
      expected: "3\n3", memcheck: true, leaks: true },
    { name: "chain: character and length of a string field",
      source: lines("struct D {", "    var name: string;", "}") + "\n" + main(lines("var d = D { name: \"dee\" };", "print(d.name[0]);", "print(d.name.len());")),
      expected: "100\n3", memcheck: true, leaks: true },
    { name: "chain: .len() on a string variable",
      source: main(lines("var string s = \"Hello\";", "print(s.len());")), expected: "5" },
    { name: "chain: element of a tuple returned by a call",
      source: lines("function pair() { return (7, inttostr(8)); }") + "\n" + main(lines("print(pair().1);", "print(pair().0);")),
      expected: "8\n7", memcheck: true, leaks: true },
    { name: "ownership: writing through a copy changes the shared array",
      source: main(lines("var int[] a = [1, 2];", "var int[] b = a;", "b[0] = 9;", "print(a[0] + b[1]);")), expected: "11", memcheck: true, leaks: true },
    { name: "string: changing a character in place is an error",
      source: main(lines("var string s = \"Hello\";", "s[0] = 'J';")), shouldError: true, errorMatch: /can't be changed in place/ },
    { name: "chain: length of a tuple's string element",
      source: main(lines("var t = (5, \"five\");", "print(t.1.len());")), expected: "4", memcheck: true, leaks: true },
    { name: "chain: method on an array element in a loop",
      source: lines("struct P {", "    var x: int;", "    fn get() { return this.x; }", "}") + "\n" + main(lines("var P[] ps = [P { x: 1 }, P { x: 2 }, P { x: 3 }];", "var s = 0;", "var i = 0;", "while (i < ps.len()) {", "    s += ps[i].get();", "    i++;", "}", "print(s);")),
      expected: "6", memcheck: true, leaks: true },

    // ── Typed arrays: string and float elements ──

    { name: "array: string literal elements",
      source: main(lines("var string[] xs = [\"a\", \"bb\", inttostr(33)];", "print(xs[0]);", "print(xs[2] + \"!\");", "print(xs.len());")),
      expected: "a\n33!\n3", memcheck: true, leaks: true },
    { name: "array: string element replaced and compared",
      source: main(lines("var string[] xs = [\"a\", \"b\"];", "xs[1] = \"changed\";", "print(xs[1]);", "print(xs[1] == \"changed\");")),
      expected: "changed\ntrue", memcheck: true, leaks: true },
    { name: "array: storing a string variable copies it",
      source: main(lines("var string[] xs = [\"a\"];", "var string s = inttostr(5);", "xs[0] = s;", "s = s + \"x\";", "print(xs[0]);", "print(s);")),
      expected: "5\n5x", memcheck: true, leaks: true },
    { name: "array: new string array starts as empty strings",
      source: main(lines("var string[] ws = new string[3];", "print(ws[1] == \"\");", "var i = 0;", "while (i < 3) {", "    ws[i] = ws[i] + inttostr(i);", "    i++;", "}", "print(ws[2]);")),
      expected: "true\n2", memcheck: true, leaks: true },
    { name: "array: for-in over strings",
      source: main(lines("var string[] xs = [\"x\", \"y\", \"z\"];", "var string all = \"\";", "for (w in xs) { all = all + w; }", "print(all);")),
      expected: "xyz", memcheck: true, leaks: true },
    { name: "array: slice of a string array copies the strings",
      source: main(lines("var string[] xs = [\"a\", \"b\", \"c\"];", "var string[] part = xs[1..3];", "xs[1] = \"z\";", "print(part[0]);", "print(part.len());")),
      expected: "b\n2", memcheck: true, leaks: true },
    { name: "array: float literal and new float array",
      source: main(lines("var float[] f = [1.5, 2.5];", "print(f[1]);", "var float[] h = new float[2];", "h[1] = 3.25;", "print(h[1] * 2);")),
      expected: "2.5\n6.5", memcheck: true, leaks: true },
    { name: "array: ints in a float array are converted",
      source: main(lines("var float[] g = [1, 2, 3];", "print(g[2] / 2);", "g[0] = 7;", "print(g[0] + 0.5);")),
      expected: "1.5\n7.5", memcheck: true, leaks: true },
    { name: "array: for-in over floats",
      source: main(lines("var float[] f = [1.5, 2.5];", "var float total = 0.0;", "for (x in f) { total += x; }", "print(total);")),
      expected: "4", memcheck: true, leaks: true },
    { name: "array: string array returned from a function",
      source: lines("function names() { return [\"ann\", \"bob\"]; }") + "\n" + main(lines("var string[] n = names();", "print(n[1]);")),
      expected: "bob", memcheck: true, leaks: true },
    { name: "array: mixed element types is an error",
      source: main(lines("var xs = [1, \"a\"];")), shouldError: true, errorMatch: /same type/ },

    // ── Arrays of structs ──

    { name: "array2d: slicing an array of rows is an error",
      source: main(lines("var int[][] m = new int[3][2];", "var int[][] part = m[0..2];")), shouldError: true, errorMatch: /Can't slice an array of int\[\]/ },
    { name: "struct array: slicing is an error",
      source: lines("struct P {", "    var x: int;", "}") + "\n" + main(lines("var P[] ps = [P { x: 1 }, P { x: 2 }];", "var P[] part = ps[0..1];")),
      shouldError: true, errorMatch: /Can't slice an array of P/ },
    { name: "struct array: literal, field read and write",
      source: lines("struct P {", "    var x: int;", "}") + "\n" + main(lines("var P[] ps = [P { x: 1 }, P { x: 2 }];", "ps[1].x = 20;", "print(ps[0].x + ps[1].x);")),
      expected: "21", memcheck: true, leaks: true },
    { name: "struct array: new gives zeroed, usable elements",
      source: lines("struct P {", "    var name: string;", "    var n: int;", "}") + "\n" + main(lines("var P[] ps = new P[3];", "print(ps[2].n);", "ps[0].name = \"a\";", "print(ps[0].name);")),
      expected: "0\na", memcheck: true, leaks: true },
    { name: "struct array: element replaced",
      source: lines("struct P {", "    var name: string;", "}") + "\n" + main(lines("var P[] ps = [P { name: inttostr(1) }];", "ps[0] = P { name: inttostr(2) };", "print(ps[0].name);")),
      expected: "2", memcheck: true, leaks: true },
    { name: "struct array: for-in reads each struct",
      source: lines("struct P {", "    var x: int;", "}") + "\n" + main(lines("var P[] ps = [P { x: 1 }, P { x: 2 }, P { x: 3 }];", "var s = 0;", "for (p in ps) { s += p.x; }", "print(s);")),
      expected: "6", memcheck: true, leaks: true },
    { name: "struct array: methods on elements",
      source: lines("struct P {", "    var name: string;", "    fn get() { return this.name; }", "}") + "\n" + main(lines("var P[] ps = [P { name: \"a\" }, P { name: inttostr(2) }];", "print(ps[1].get());", "for (p in ps) { print(p.get()); }")),
      expected: "2\na\n2", memcheck: true, leaks: true },
    { name: "struct array: filled in a loop",
      source: lines("struct P {", "    var n: int;", "}") + "\n" + main(lines("var P[] ps = new P[4];", "var i = 0;", "while (i < 4) {", "    ps[i] = P { n: i * i };", "    i++;", "}", "print(ps[3].n);")),
      expected: "9", memcheck: true, leaks: true },
    { name: "struct array: inside another struct",
      source: lines("struct Node {", "    var val: int;", "    var tag: string;", "}", "struct List {", "    var items: Node[];", "}") + "\n" + main(lines("var l = List { items: [Node { val: 2, tag: \"b\" }, Node { val: 3, tag: inttostr(3) }] };", "l.items[0] = Node { val: 20, tag: \"bb\" };", "print(l.items[0].val);", "print(l.items[1].tag);")),
      expected: "20\n3", memcheck: true, leaks: true },
    { name: "struct array: passed to a function that changes an element",
      source: lines("struct P {", "    var x: int;", "}", "function bump(P[] ps) {", "    ps[0].x = ps[0].x + 1;", "    return 0;", "}") + "\n" + main(lines("var P[] ps = [P { x: 1 }];", "bump(ps);", "bump(ps);", "print(ps[0].x);")),
      expected: "3", memcheck: true, leaks: true },
    { name: "struct array: variable holding an element is stale after the element is replaced",
      source: lines("struct P {", "    var x: int;", "}") + "\n" + main(lines("var P[] ps = [P { x: 1 }];", "var P p = ps[0];", "ps[0] = P { x: 5 };", "print(p.x);")),
      shouldError: true, errorMatch: /p refers to ps's value/ },

    // ── Memory: values returned from functions and methods ──

    { name: "memory: 2-D array returned from a function (rows freed)",
      source: lines("function grid() { return new int[3][4]; }") + "\n" + main(lines("var int[][] g = grid();", "g[2][3] = 5;", "print(g[2][3]);")),
      expected: "5", memcheck: true, leaks: true },
    { name: "memory: tuple with strings returned from a function",
      source: lines("function pair() { return (inttostr(1), \"two\"); }") + "\n" + main(lines("var t = pair();", "print(t.0);", "print(t.1);")),
      expected: "1\ntwo", memcheck: true, leaks: true },
    { name: "memory: struct with a string field returned from a function",
      source: lines("struct P {", "    var name: string;", "}", "function mkp(string s) { return P { name: s }; }") + "\n" + main(lines("var P p = mkp(inttostr(9));", "print(p.name);")),
      expected: "9", memcheck: true, leaks: true },
    { name: "memory: method returning a new struct",
      source: lines("struct P {", "    var name: string;", "    fn clone() { return P { name: this.name + \"'\" }; }", "}") + "\n" + main(lines("var p = P { name: \"a\" };", "var P q = p.clone();", "print(q.name);")),
      expected: "a'", memcheck: true, leaks: true },
    { name: "memory: method returning a string field gives a copy",
      source: lines("struct P {", "    var name: string;", "    fn label() { return this.name; }", "}") + "\n" + main(lines("var p = P { name: inttostr(4) };", "var string l = p.label();", "p.name = \"z\";", "print(l);", "print(p.label());")),
      expected: "4\nz", memcheck: true, leaks: true },
    { name: "memory: struct-typed field freed with its struct",
      source: lines("struct P {", "    var name: string;", "}", "struct Box {", "    var inner: P;", "}") + "\n" + main(lines("var b = Box { inner: P { name: inttostr(1) } };", "b.inner = P { name: inttostr(2) };", "print(b.inner.name);")),
      expected: "2", memcheck: true, leaks: true },
    { name: "memory: linked list of structs",
      source: lines("struct Node {", "    var val: int;", "    var next: Node;", "}") + "\n" + main(lines("var head = Node { val: 1 };", "head.next = Node { val: 2 };", "head.next.next = Node { val: 3 };", "print(head.next.next.val);")),
      expected: "3", memcheck: true, leaks: true },
    { name: "memory: tuple holding an array and a string",
      source: lines("function mk() { return (new int[2], inttostr(4)); }") + "\n" + main(lines("var t = mk();", "print(t.1);", "print(t.0.len());")),
      expected: "4\n2", memcheck: true, leaks: true },
    { name: "memory: global string array reassigned",
      source: lines("var string[] G = [\"x\", \"y\"];") + "\n" + main(lines("G = [\"p\", inttostr(2)];", "G[0] = \"q\";", "print(G[0] + G[1]);")),
      expected: "q2", memcheck: true, leaks: true },

    // ── Ownership: variables that refer to another value ──

    { name: "ownership: copy of an array is stale after the original is reassigned",
      source: main(lines("var int[] a = [5];", "var int[] b = a;", "a = new int[3];", "print(b[0]);")),
      shouldError: true, errorMatch: /b refers to a's value/ },
    { name: "ownership: copy of an array field is stale after the field is replaced",
      source: lines("struct D {", "    var tags: int[];", "}") + "\n" + main(lines("var d = D { tags: [7, 8] };", "var int[] x = d.tags;", "d.tags = new int[2];", "print(x[0]);")),
      shouldError: true, errorMatch: /x refers to d's value/ },
    { name: "ownership: copy stays valid after a read-only call and an int write",
      source: lines("struct D {", "    var tags: int[];", "}", "function sum(int[] a) {", "    var s = 0;", "    for (x in a) { s += x; }", "    return s;", "}") + "\n" + main(lines("var d = D { tags: [7, 8] };", "var int[] x = d.tags;", "print(sum(d.tags));", "d.tags[0] = 1;", "print(x[0] + x[1]);")),
      expected: "15\n9", memcheck: true, leaks: true },
    { name: "ownership: copy is stale after a call that may change the struct",
      source: lines("struct D {", "    var tags: int[];", "}", "function reset(D d) {", "    d.tags = new int[1];", "    return 0;", "}") + "\n" + main(lines("var d = D { tags: [7, 8] };", "var int[] x = d.tags;", "reset(d);", "print(x[0]);")),
      shouldError: true, errorMatch: /passed to reset, which may change it/ },
    { name: "ownership: a variable can't outlive what it refers to",
      source: main(lines("var int[] outer = new int[1];", "var i = 0;", "while (i < 2) {", "    var int[] inner = [i];", "    outer = inner;", "    i++;", "}")),
      shouldError: true, errorMatch: /would still refer to inner's value/ },
    { name: "ownership: can't return part of a local struct",
      source: lines("struct D {", "    var tags: int[];", "}", "function leak() {", "    var d = D { tags: [1] };", "    return d.tags;", "}") + "\n" + main(lines("print(leak()[0]);")),
      shouldError: true, errorMatch: /points into d/ },
    { name: "ownership: a parameter can't be stored into an array",
      source: lines("function keep(int[] a) {", "    var int[][] m = new int[1][1];", "    m[0] = a;", "    return 0;", "}") + "\n" + main(lines("return 0;")),
      shouldError: true, errorMatch: /belongs to the caller/ },
    { name: "ownership: a copy of a returned argument is stale after the argument is reassigned",
      source: lines("function first(int[] a) { return a; }") + "\n" + main(lines("var int[] a = [1, 2];", "var int[] r = first(a);", "a = [3];", "print(r[0]);")),
      shouldError: true, errorMatch: /r refers to a's value/ },

    // ── String operations ──

    { name: "string: substring",
      source: main(lines("var string s = \"Hello, World\";", "print(s[0..5]);", "print(s[7..12]);")), expected: "Hello\nWorld", memcheck: true, leaks: true },
    { name: "string: substring bounds are clamped",
      source: main(lines("var string s = \"abc\";", "print(s[1..100]);", "print(s[2..1] == \"\");")), expected: "bc\ntrue", memcheck: true, leaks: true },
    { name: "string: substring of a field and reassigned",
      source: lines("struct D {", "    var name: string;", "}") + "\n" + main(lines("var d = D { name: \"hello\" };", "var string u = d.name[1..4];", "u = u[1..2];", "print(u);")),
      expected: "l", memcheck: true, leaks: true },
    { name: "string: str_find",
      source: main(lines("var string s = \"Hello, World\";", "print(str_find(s, \"World\"));", "print(str_find(s, \"xyz\"));", "print(str_find(s, \"H\"));")), expected: "7\n-1\n0" },
    { name: "string: str_contains",
      source: main(lines("var string s = \"Hello, World\";", "print(str_contains(s, \"lo, W\"));", "print(str_contains(s, \"low\"));")), expected: "1\n0" },
    { name: "string: str_upper and str_lower",
      source: main(lines("var string s = \"Hi, Bob 42\";", "print(str_upper(s));", "print(str_lower(s));", "print(s);")),
      expected: "HI, BOB 42\nhi, bob 42\nHi, Bob 42", memcheck: true, leaks: true },
    { name: "string: chartostr",
      source: main(lines("var string s = \"xyz\";", "print(chartostr(s[1]) + \"!\");", "print(chartostr('q'));")), expected: "y!\nq", memcheck: true, leaks: true },
    { name: "string: ordering of equal prefixes and cases",
      source: main(lines("print(\"apple\" < \"apples\");", "print(\"b\" > \"abc\");", "print(\"Z\" < \"a\");")), expected: "true\ntrue\ntrue" },
    { name: "string: sorting a string array",
      source: main(lines("var string[] w = [\"pear\", \"apple\", \"fig\"];", "var i = 0;", "while (i < w.len()) {", "    var j = i + 1;", "    while (j < w.len()) {", "        if (w[j] < w[i]) {", "            var string tmp = w[i];", "            w[i] = w[j];", "            w[j] = tmp;", "        }", "        j++;", "    }", "    i++;", "}", "print(w[0] + \",\" + w[1] + \",\" + w[2]);")),
      expected: "apple,fig,pear", memcheck: true, leaks: true },

    // ── const ──

    { name: "const: local const can be read",
      source: main(lines("const int k = 3;", "print(k * 2);")), expected: "6" },
    { name: "const: global const can't be reassigned",
      source: lines("const int LIMIT = 3;") + "\n" + main(lines("LIMIT = 4;")), shouldError: true, errorMatch: /Cannot assign to const variable 'LIMIT'/ },
    { name: "const: += on a const is an error",
      source: main(lines("const n = 1;", "n += 1;")), shouldError: true, errorMatch: /Cannot assign to const variable 'n'/ },
    { name: "const: ++ on a const is an error",
      source: main(lines("const n = 1;", "n++;")), shouldError: true, errorMatch: /Cannot assign to const variable 'n'/ },
    { name: "const: a const array's elements can still change",
      source: main(lines("const int[] a = [1, 2];", "a[0] = 5;", "print(a[0] + a[1]);")), expected: "7" },

    // ── Compound assignment with floats ──

    { name: "types: float += int converts the int",
      source: main(lines("var f = 1.5;", "var n = 2;", "f += n;", "print(f);")), expected: "3.5" },
    { name: "types: int += float truncates like an assignment",
      source: main(lines("var n = 2;", "n += 1.9;", "print(n);")), expected: "3" },

    // ── Tuple types ──

    { name: "tuple type: parameter declared as a tuple",
      source: lines("function show((string, int) t) {", "    print(t.0);", "    print(t.1 + 1);", "    return 0;", "}") + "\n" + main(lines("var t = (inttostr(7), 3);", "show(t);")),
      expected: "7\n4", memcheck: true, leaks: true },
    { name: "tuple type: variable declared as a tuple",
      source: lines("function swap((string, int) t) { return (t.1, t.0); }") + "\n" + main(lines("var (int, string) s = swap((\"a\", 1));", "print(s.1 + \"!\");", "print(s.0 + 1);")),
      expected: "a!\n2", memcheck: true, leaks: true },
    { name: "tuple type: nested tuples",
      source: main(lines("var (string, (int, string)) n = (\"a\", (2, \"b\"));", "print(n.1.1);", "print(n.1.0 + 5);")),
      expected: "b\n7", memcheck: true, leaks: true },
    { name: "tuple type: array of tuples",
      source: main(lines("var (string, int)[] list = [(\"x\", 1), (\"y\", 2)];", "print(list[1].0);", "print(list[0].1 + list[1].1);")),
      expected: "y\n3", memcheck: true, leaks: true },
    { name: "tuple type: struct field of tuple type",
      source: lines("struct Rec {", "    var pair: (string, int);", "}") + "\n" + main(lines("var r = Rec { pair: (inttostr(4), 5) };", "print(r.pair.0);", "r.pair = (\"q\", 1);", "print(r.pair.0 + inttostr(r.pair.1));")),
      expected: "4\nq1", memcheck: true, leaks: true },
    { name: "tuple type: wrong tuple argument is an error",
      source: lines("function show((string, int) t) { return 0; }") + "\n" + main(lines("show((1, 2));")),
      shouldError: true, errorMatch: /Argument 1 of show should be \(string,int\), not \(int,int\)/ },
    { name: "tuple type: wrong tuple in a declaration is an error",
      source: main(lines("var (int, string) x = (\"a\", 1);")), shouldError: true, errorMatch: /declared \(int,string\), inferred \(string,int\)/ },
    { name: "tuple type: element index past the end is an error",
      source: main(lines("var t = (1, 2);", "print(t.2);")), shouldError: true, errorMatch: /has no element 2/ },
    { name: "tuple type: tuple parameter passed on to another function",
      source: lines("function inner((string, int) t) { return t.0 + inttostr(t.1); }", "function outer((string, int) t) { return inner(t); }") + "\n" + main(lines("print(outer((\"n\", 9)));")),
      expected: "n9", memcheck: true, leaks: true },

    // ── Struct field defaults ──

    { name: "default: fields left out of a literal use their defaults",
      source: lines("struct Player {", "    var name: string = \"anon\";", "    var hp: int = 100;", "    var level: float = 1.5;", "}") + "\n" + main(lines("var p = Player { };", "print(p.name);", "print(p.hp);", "print(p.level);")),
      expected: "anon\n100\n1.5", memcheck: true, leaks: true },
    { name: "default: a given value overrides the default",
      source: lines("struct Player {", "    var name: string = \"anon\";", "    var hp: int = 100;", "}") + "\n" + main(lines("var p = Player { name: inttostr(3), hp: 5 };", "print(p.name);", "print(p.hp);")),
      expected: "3\n5", memcheck: true, leaks: true },
    { name: "default: array defaults are new for every struct",
      source: lines("struct Team {", "    var scores: int[] = [];", "    var tags: string[] = [\"new\"];", "}") + "\n" + main(lines("var a = Team { };", "var b = Team { };", "a.tags[0] = \"changed\";", "print(b.tags[0]);", "print(a.scores.len());")),
      expected: "new\n0", memcheck: true, leaks: true },
    { name: "default: struct-typed default",
      source: lines("struct Player {", "    var hp: int = 100;", "}", "struct Team {", "    var captain: Player = Player { };", "}") + "\n" + main(lines("var t = Team { };", "print(t.captain.hp);")),
      expected: "100", memcheck: true, leaks: true },
    { name: "default: new struct array elements use defaults",
      source: lines("struct Player {", "    var name: string = \"anon\";", "    var hp: int = 100;", "}") + "\n" + main(lines("var Player[] ps = new Player[3];", "print(ps[2].name);", "print(ps[1].hp);")),
      expected: "anon\n100", memcheck: true, leaks: true },
    { name: "default: a child inherits its parent's defaults",
      source: lines("struct Animal {", "    var name: string = \"animal\";", "}", "struct Dog extends Animal {", "    var breed: string = \"mutt\";", "}") + "\n" + main(lines("var d = Dog { };", "print(d.name + \" \" + d.breed);")),
      expected: "animal mutt", memcheck: true, leaks: true },
    { name: "default: reading a field that was never set stops the program",
      source: lines("struct Team {", "    var name: string;", "    var scores: int[];", "}") + "\n" + main(lines("var t = Team { name: \"reds\" };", "print(1);", "print(t.scores.len());", "print(2);")),
      expected: "1", exitCode: 1, stderrMatch: /Error: Team\.scores was never set/ },
    { name: "default: a string field that was never set stops the program",
      source: lines("struct P {", "    var name: string;", "    var n: int;", "}") + "\n" + main(lines("var p = P { n: 4 };", "print(p.n);", "print(p.name);")),
      expected: "4", exitCode: 1, stderrMatch: /Error: P\.name was never set/ },
    { name: "default: a field set after construction can be read",
      source: lines("struct Team {", "    var scores: int[];", "}") + "\n" + main(lines("var t = Team { };", "t.scores = [4, 5];", "print(t.scores[1]);")),
      expected: "5", memcheck: true, leaks: true },
    { name: "default: the default must fit the field's type",
      source: lines("struct T {", "    var hp: int = \"x\";", "}") + "\n" + main(lines("return 0;")), shouldError: true, errorMatch: /Default for T\.hp should be int, not string/ },
    { name: "default: a heap default must be a new value",
      source: lines("var int[] G = [1];", "struct T {", "    var scores: int[] = G;", "}") + "\n" + main(lines("return 0;")), shouldError: true, errorMatch: /must be a new value/ },

    // ── Inheritance: children stored as their parent type ──

    { name: "inheritance: child in a parent-typed field is freed as the child",
      source: lines("struct Animal {", "    var name: string;", "    fn speak() { return 0; }", "}", "struct Dog extends Animal {", "    var breed: string;", "    overrides {", "        fn speak() { return 1; }", "    }", "}", "struct Pen {", "    var a: Animal;", "}") + "\n" +
              main(lines("var p = Pen { a: Dog { name: \"rex\", breed: inttostr(5) } };", "print(p.a.speak());", "p.a = Dog { name: \"d\", breed: inttostr(6) };", "print(p.a.speak());")),
      expected: "1\n1", memcheck: true, leaks: true },
    { name: "inheritance: parent-typed array holding children",
      source: lines("struct Animal {", "    var name: string;", "    fn speak() { return 0; }", "}", "struct Dog extends Animal {", "    var breed: string;", "    overrides {", "        fn speak() { return 1; }", "    }", "}") + "\n" +
              main(lines("var Animal[] zoo = [Dog { name: \"a\", breed: inttostr(1) }, Animal { name: inttostr(2) }];", "print(zoo[0].speak() + zoo[1].speak());", "zoo[0] = Animal { name: \"c\" };", "print(zoo[0].speak());")),
      expected: "1\n0", memcheck: true, leaks: true },
    { name: "inheritance: literal of mixed children becomes an array of their parent",
      source: lines("struct A {", "    var n: int;", "    fn who() { return 1; }", "}", "struct B extends A {", "    var s: string;", "    overrides {", "        fn who() { return 2; }", "    }", "}") + "\n" +
              main(lines("var all = [A { n: 1 }, B { n: 2, s: inttostr(3) }];", "var t = 0;", "for (x in all) { t += x.who(); }", "print(t);")),
      expected: "3", memcheck: true, leaks: true },
    { name: "inheritance: method inherited from a grandparent",
      source: lines("struct A {", "    var n: int;", "    fn base() { return this.n * 10; }", "}", "struct B extends A {", "    var m: int;", "}", "struct C extends B {", "    var k: string;", "}") + "\n" +
              main(lines("var c = C { n: 1, m: 2, k: inttostr(3) };", "print(c.base());")),
      expected: "10", memcheck: true, leaks: true },
    { name: "inheritance: three levels freed through a parent-typed variable",
      source: lines("struct A {", "    var n: int;", "}", "struct B extends A {", "    var s: string;", "}", "struct C extends B {", "    var t: string;", "}", "function mk() { return C { n: 1, s: inttostr(2), t: inttostr(3) }; }") + "\n" +
              main(lines("var A a = mk();", "print(a.n);")),
      expected: "1", memcheck: true, leaks: true },
    { name: "inheritance: storing a parent where a child is expected is an error",
      source: lines("struct Animal {", "    var name: string;", "}", "struct Dog extends Animal {", "    var breed: string;", "}") + "\n" + main(lines("var Dog[] dogs = [Dog { name: \"a\", breed: \"b\" }];", "dogs[0] = Animal { name: \"x\" };")),
      shouldError: true, errorMatch: /can't store Animal where Dog is expected/ },
    { name: "inheritance: struct without methods but with a child",
      source: lines("struct Shape {", "    var label: string;", "}", "struct Circle extends Shape {", "    var r: int;", "    var tag: string;", "}", "struct Holder {", "    var s: Shape;", "}") + "\n" +
              main(lines("var h = Holder { s: Circle { label: \"c\", r: 2, tag: inttostr(9) } };", "print(h.s.label);")),
      expected: "c", memcheck: true, leaks: true },
    { name: "inheritance: a child in a parent-typed struct array is replaced",
      source: lines("struct Animal {", "    var name: string;", "}", "struct Dog extends Animal {", "    var breed: string;", "}") + "\n" + main(lines("var Animal[] zoo = new Animal[2];", "zoo[1] = Dog { name: \"d\", breed: inttostr(4) };", "zoo[1] = Dog { name: \"e\", breed: inttostr(5) };", "print(zoo[1].name);")),
      expected: "e", memcheck: true, leaks: true },

    // ── none: an empty struct field ─────────────────────────────────────

    { name: "none: a struct field defaulting to none, compared with ==",
      source: lines("struct Node {", "    var val: int;", "    var next: Node = none;", "}",
                    "function sum(Node head) {", "    var total = 0;", "    var Node cur = head;", "    while (true) {",
                    "        total += cur.val;", "        if (cur.next == none) { break; }", "        cur = cur.next;", "    }",
                    "    return total;", "}") + "\n" +
              main(lines("var head = Node { val: 1, next: Node { val: 2, next: Node { val: 3 } } };", "print(sum(head));", "print(head.next.next.next == none);")),
      expected: "6\ntrue", memcheck: true, leaks: true },
    { name: "none: a string field set later and compared with !=",
      source: lines("struct P {", "    var tag: string = none;", "}") + "\n" +
              main(lines("var p = P {};", "print(p.tag == none);", "p.tag = inttostr(9);", "print(p.tag != none);", "print(p.tag);")),
      expected: "true\ntrue\n9", memcheck: true, leaks: true },
    { name: "none: assigning none frees the old value",
      source: lines("struct P {", "    var tag: string = none;", "    var xs: int[] = none;", "}") + "\n" +
              main(lines("var p = P { tag: inttostr(5), xs: [1, 2] };", "p.tag = none;", "p.xs = none;", "print(p.tag == none);", "print(p.xs == none);")),
      expected: "true\ntrue", memcheck: true, leaks: true },
    { name: "none: cutting a linked list frees the rest",
      source: lines("struct Node {", "    var val: int;", "    var next: Node = none;", "}") + "\n" +
              main(lines("var head = Node { val: 1, next: Node { val: 2, next: Node { val: 3 } } };", "head.next = none;", "print(head.val);", "print(head.next == none);")),
      expected: "1\ntrue", memcheck: true, leaks: true },
    { name: "none: given in a struct literal",
      source: lines("struct Node {", "    var val: int;", "    var next: Node;", "}") + "\n" +
              main(lines("var n = Node { val: 4, next: none };", "print(n.next == none);", "n.next = Node { val: 5, next: none };", "print(n.next.val);")),
      expected: "true\n5", memcheck: true, leaks: true },
    { name: "none: reading a field that is none is a runtime error",
      source: lines("struct P {", "    var tag: string = none;", "}") + "\n" + main(lines("var p = P {};", "print(p.tag);")),
      expected: "", exitCode: 1, stderrMatch: /Error: .*none/ },
    { name: "none: a local variable can't be none",
      source: main(`var int[] a = none;`), shouldError: true, errorMatch: /none can only be stored in a struct field/ },
    { name: "none: an argument can't be none",
      source: `function f(int[] a) { return 0; }\n` + main(`f(none);`), shouldError: true, errorMatch: /none can only be stored in a struct field/ },
    { name: "none: an int field can't be none",
      source: lines("struct P {", "    var n: int = none;", "}") + "\n" + main(`print(1);`), shouldError: true, errorMatch: /An int field can't be none/ },
    { name: "none: arithmetic on none is an error",
      source: lines("struct P {", "    var tag: string = none;", "}") + "\n" + main(lines("var p = P {};", "print(none + 1);")), shouldError: true },

    // ── Growable arrays: push, pop, insert, remove ──────────────────────

    { name: "array push: grows an empty array",
      source: main(lines("var int[] a = [];", "var i = 0;", "while (i < 100) {", "    a.push(i);", "    i++;", "}", "print(a.len());", "print(a[99] + a[0]);")),
      expected: "100\n99", memcheck: true, leaks: true },
    { name: "array push: from a function the caller sees",
      source: lines("function fill(int[] a, int n) {", "    var i = 0;", "    while (i < n) {", "        a.push(i * i);", "        i++;", "    }", "    return 0;", "}") + "\n" +
              main(lines("var int[] a = [];", "fill(a, 5);", "print(a.len());", "print(a[4]);")),
      expected: "5\n16", memcheck: true, leaks: true },
    { name: "array pop: returns the last element",
      source: main(lines("var int[] a = [1, 2, 3];", "print(a.pop());", "print(a.len());", "print(a.pop() + a.pop());", "print(a.len());")),
      expected: "3\n2\n3\n0", memcheck: true, leaks: true },
    { name: "array pop: from an empty array is a runtime error",
      source: main(lines("var int[] a = [];", "print(a.pop());")),
      expected: "", exitCode: 1, stderrMatch: /Error: pop from an empty array/ },
    { name: "array insert and remove shift elements",
      source: main(lines("var int[] a = [1, 2, 3];", "a.insert(0, 9);", "a.insert(4, 8);", "print(a[0] * 10 + a[1]);", "print(a.remove(1));", "print(a[1]);", "print(a.len());", "print(a[3]);")),
      expected: "91\n1\n2\n4\n8", memcheck: true, leaks: true },
    { name: "array remove: out of range is a runtime error",
      source: main(lines("var int[] a = [1];", "print(a.remove(1));")),
      expected: "", exitCode: 1, stderrMatch: /Error: index out of bounds/ },
    { name: "array push: strings are copied in, popped strings are owned",
      source: main(lines("var string[] words = [];", "words.push(\"x\");", "var string w = inttostr(7);", "words.push(w);", "w = \"changed\";", "print(words[1]);", "var string last = words.pop();", "print(last + words[0]);")),
      expected: "7\n7x", memcheck: true, leaks: true },
    { name: "array push: structs move in, remove hands them back",
      source: lines("struct P {", "    var name: string;", "}") + "\n" +
              main(lines("var P[] ps = [];", "ps.push(P { name: \"a\" });", "ps.push(P { name: inttostr(2) });", "var P q = ps.remove(0);", "print(q.name + ps[0].name);", "print(ps.len());")),
      expected: "a2\n1", memcheck: true, leaks: true },
    { name: "array push: float arrays convert ints",
      source: main(lines("var float[] f = [];", "f.push(2);", "f.push(1.5);", "print(f.pop() + f[0]);")),
      expected: "3.5", memcheck: true, leaks: true },
    { name: "array push: arrays of arrays",
      source: main(lines("var int[][] rows = [];", "rows.push([1, 2]);", "rows.push(new int[3]);", "rows[1].push(7);", "print(rows[0][1] + rows.len());", "print(rows[1].len() + rows[1][3]);")),
      expected: "4\n11", memcheck: true, leaks: true },
    { name: "array push: the wrong element type is an error",
      source: main(lines("var int[] a = [];", "a.push(\"x\");")), shouldError: true, errorMatch: /can.t store string where int is expected/ },
    { name: "array push: using a pushed array afterwards is an error",
      source: main(lines("var int[][] rows = [];", "var int[] r = [1];", "rows.push(r);", "r[0] = 2;")), shouldError: true, errorMatch: /was stored into an array or struct/ },

    // ── Escape sequences ─────────────────────────────────────────────────

    { name: "escape: tab, newline, quote and backslash in strings",
      source: main(lines("print(\"a\\tb\\nc\");", "print(\"q: \\\" b: \\\\ .\");", "print(len(\"x\\ny\"));")),
      expected: "a\tb\nc\nq: \" b: \\ .\n3" },
    { name: "escape: char literals",
      source: main(lines("print('\\n');", "print('\\'' == 39);", "print('\\\\');", "print(\"tab\" + chartostr('\\t') + \"end\");")),
      expected: "10\ntrue\n92\ntab\tend" },
    { name: "escape: \\0 and \\r",
      source: main(lines("print('\\0');", "print('\\r');", "print(len(\"a\\rb\"));")),
      expected: "0\n13\n3" },
    { name: "escape: an unknown escape is an error",
      source: main(`print("bad \\q");`), shouldError: true, errorMatch: /Unknown escape/ },
    { name: "escape: an unterminated string is an error",
      source: main(`print("abc);`), shouldError: true, errorMatch: /Unterminated string/ },

    // ── String library (stdlib/string.l, imported automatically) ────────

    { name: "strlib: str_split",
      source: main(lines("var string[] parts = str_split(\"a,b,,c\", \",\");", "print(parts.len());", "print(parts[0] + parts[1] + parts[3]);", "print(parts[2] == \"\");")),
      expected: "4\nabc\ntrue", memcheck: true, leaks: true },
    { name: "strlib: str_split with a longer separator and none found",
      source: main(lines("var string[] a = str_split(\"x--y--z\", \"--\");", "print(a.len());", "print(a[2]);", "var string[] b = str_split(\"abc\", \";\");", "print(b.len());", "print(b[0]);")),
      expected: "3\nz\n1\nabc", memcheck: true, leaks: true },
    { name: "strlib: str_join",
      source: main(lines("var string[] parts = [\"a\", \"b\", \"c\"];", "print(str_join(parts, \", \"));", "var string[] empty = [];", "print(str_join(empty, \",\") == \"\");")),
      expected: "a, b, c\ntrue", memcheck: true, leaks: true },
    { name: "strlib: split then join round trip",
      source: main(lines("var string s = \"one two three\";", "print(str_join(str_split(s, \" \"), \"_\"));")),
      expected: "one_two_three", memcheck: true, leaks: true },
    { name: "strlib: str_trim",
      source: main(lines("print(\"[\" + str_trim(\"  hi there \\t\\n\") + \"]\");", "print(\"[\" + str_trim(\"   \") + \"]\");", "print(\"[\" + str_trim(\"x\") + \"]\");")),
      expected: "[hi there]\n[]\n[x]", memcheck: true, leaks: true },
    { name: "strlib: str_replace",
      source: main(lines("print(str_replace(\"a-b-c\", \"-\", \"+\"));", "print(str_replace(\"aaa\", \"a\", \"bb\"));", "print(str_replace(\"abc\", \"x\", \"y\"));", "print(str_replace(\"abc\", \"\", \"y\"));")),
      expected: "a+b+c\nbbbbbb\nabc\nabc", memcheck: true, leaks: true },
    { name: "strlib: strtofloat",
      source: main(lines("print(strtofloat(\"3.25\"));", "print(strtofloat(\"  -12.5e2\"));", "print(strtofloat(\"7\") + 0.5);", "print(strtofloat(\"1e-2\"));")),
      expected: "3.25\n-1250\n7.5\n0.01", memcheck: true, leaks: true },
    { name: "strlib: floattostr",
      source: main(lines("print(floattostr(2.5) + \"!\");", "print(floattostr(10));", "print(len(floattostr(0.125)));")),
      expected: "2.5!\n10\n5", memcheck: true, leaks: true },
    { name: "strlib: a program's own function of the same name wins",
      source: `function str_trim(string s): string { return "mine"; }\n` + main(`print(str_trim(" x "));`),
      expected: "mine" },
    { name: "strlib: in a loop without leaks",
      source: main(lines("var i = 0;", "var n = 0;", "while (i < 50) {", "    var string[] p = str_split(str_trim(\" a b c \"), \" \");", "    n += p.len();", "    i++;", "}", "print(n);")),
      expected: "150", memcheck: true, leaks: true },

    // ── Argument type checks ─────────────────────────────────────────────

    { name: "args: a string where an int is expected is an error",
      source: `function add(int a, int b) { return a + b; }\n` + main(`print(add("x", 2));`), shouldError: true, errorMatch: /add/ },
    { name: "args: an int where a string is expected is an error",
      source: `function greet(string s) { return len(s); }\n` + main(`print(greet(5));`), shouldError: true },
    { name: "args: ints convert to float parameters",
      source: `function half(float x) { return x / 2.0; }\n` + main(`print(half(3));`), expected: "1.5" },
    { name: "args: floats convert to int parameters (truncating)",
      source: `function twice(int x) { return x * 2; }\n` + main(`print(twice(2.9));`), expected: "4" },
    { name: "args: method arguments are checked",
      source: lines("struct P {", "    var n: int;", "    fn scale(float k) { return this.n * k; }", "}") + "\n" + main(lines("var p = P { n: 2 };", "print(p.scale(\"x\"));")),
      shouldError: true },
    { name: "args: method arguments convert like function arguments",
      source: lines("struct P {", "    var n: int;", "    fn scale(float k) { return this.n * k; }", "    fn mix(int a, float b, int c, float d) { return a + b + c + d; }", "}") + "\n" +
              main(lines("var p = P { n: 2 };", "print(p.scale(2));", "print(p.scale(1.25));", "print(p.mix(1, 0.5, 2, 0.25));")),
      expected: "4\n2.5\n3.75" },
    { name: "args: wrong number of method arguments is an error",
      source: lines("struct P {", "    var n: int;", "    fn get() { return this.n; }", "}") + "\n" + main(lines("var p = P { n: 2 };", "print(p.get(1));")),
      shouldError: true, errorMatch: /expects 0 args, got 1/ },
    { name: "args: built-in argument types are checked",
      source: main(lines("var int[] a = [1];", "print(strtoint(a));")), shouldError: true },
    { name: "args: a struct of the wrong type is an error",
      source: lines("struct A {", "    var n: int;", "}", "struct B {", "    var n: int;", "}", "function f(A a) { return a.n; }") + "\n" + main(lines("var b = B { n: 1 };", "print(f(b));")),
      shouldError: true },
    { name: "args: a child struct is accepted for a parent parameter",
      source: lines("struct A {", "    var n: int;", "}", "struct B extends A {", "    var m: int;", "}", "function f(A a) { return a.n; }") + "\n" + main(lines("var b = B { n: 1, m: 2 };", "print(f(b));")),
      expected: "1", memcheck: true, leaks: true },

    // ── Division by zero ─────────────────────────────────────────────────

    { name: "div0: dividing by zero is a runtime error",
      source: main(lines("var n = 0;", "print(1);", "print(10 / n);")), expected: "1", exitCode: 1, stderrMatch: /Error: division by zero/ },
    { name: "div0: modulo by zero is a runtime error",
      source: main(lines("var n = 0;", "print(10 % n);")), expected: "", exitCode: 1, stderrMatch: /Error: division by zero/ },
    { name: "div0: the smallest int divided by -1 doesn't crash",
      source: main(lines("var big = -9223372036854775807 - 1;", "var m = -1;", "print(big / m == big);", "print(big % m);")), expected: "true\n0" },
    { name: "div0: division and modulo round toward zero",
      source: main(lines("var a = -7;", "var b = 2;", "print(a / b);", "print(a % 3);", "print(7 / -2);")), expected: "-3\n-1\n-3" },
    { name: "div0: division by a zero from a function",
      source: `function zero() { return 0; }\n` + main(`print(5 / zero());`), expected: "", exitCode: 1, stderrMatch: /Error: division by zero/ },

    // ── Functions as values ──────────────────────────────────────────────

    { name: "fn value: stored in a variable and called",
      source: lines("function twice(int x): int { return x * 2; }", "function square(int x): int { return x * x; }") + "\n" +
              main(lines("var f = twice;", "print(f(3));", "f = square;", "print(f(3));")),
      expected: "6\n9" },
    { name: "fn value: passed as an argument",
      source: lines("function twice(int x): int { return x * 2; }", "function apply(fn(int): int f, int v): int { return f(v); }") + "\n" + main(`print(apply(twice, 10));`),
      expected: "20" },
    { name: "fn value: map over an array",
      source: lines("function square(int x): int { return x * x; }", "function mapAll(int[] a, fn(int): int f) {", "    var int[] out = [];", "    for (x in a) { out.push(f(x)); }", "    return out;", "}") + "\n" +
              main(lines("var int[] r = mapAll([1, 2, 3], square);", "print(r[0] + r[1] + r[2]);")),
      expected: "14", memcheck: true, leaks: true },
    { name: "fn value: float and string results",
      source: lines("function half(float x): float { return x / 2.0; }", "function label(int n): string { return \"n\" + inttostr(n); }") + "\n" +
              main(lines("var g = half;", "print(g(3));", "var l = label;", "print(l(7) + \"!\");")),
      expected: "1.5\nn7!", memcheck: true, leaks: true },
    { name: "fn value: with a declared fn type",
      source: `function twice(int x): int { return x * 2; }\n` + main(lines("var fn(int): int h = twice;", "print(h(h(1)));")),
      expected: "4" },
    { name: "fn value: returning a new array",
      source: `function mk(int n): int[] { return new int[n]; }\n` + main(lines("var m = mk;", "print(m(4).len());")),
      expected: "4", memcheck: true, leaks: true },
    { name: "fn value: a built-in can't be a value",
      source: main(`var p = print;`), shouldError: true, errorMatch: /built-in and can't be used as a value/ },
    { name: "fn value: arguments are type checked",
      source: `function twice(int x): int { return x * 2; }\n` + main(lines("var f = twice;", "print(f(\"x\"));")), shouldError: true },
    { name: "fn value: a function without parameter types can't be a value",
      source: `function untyped(x) { return x; }\n` + main(`var f = untyped;`), shouldError: true, errorMatch: /parameters have types/ },
    { name: "fn value: a function returning a borrowed array can't be a value",
      source: `function same(int[] a): int[] { return a; }\n` + main(`var f = same;`), shouldError: true, errorMatch: /always returns a new/ },
    { name: "fn value: assigning a function of a different type is an error",
      source: lines("function twice(int x): int { return x * 2; }", "function name(int x): string { return \"x\"; }") + "\n" + main(lines("var f = twice;", "f = name;")),
      shouldError: true },

    // ── Closures ─────────────────────────────────────────────────────────

    { name: "closures: a counter keeps its variable after the outer function returns", memcheck: true, leaks: true,
      source: lines(
        "function makeCounter() {",
        "    var int count = 0;",
        "    function counter(): int {",
        "        count++;",
        "        return count;",
        "    }",
        "    return counter;",
        "}") + "\n" + main(lines(
        "var fn(): int counter = makeCounter();",
        "print(counter());",
        "print(counter());")),
      expected: "1\n2" },
    { name: "closures: each call of the outer function makes new variables", memcheck: true, leaks: true,
      source: lines(
        "function makeCounter(): fn(): int {",
        "    var int count = 0;",
        "    function next(): int { count++; return count; }",
        "    return next;",
        "}") + "\n" + main(lines(
        "var a = makeCounter();",
        "var b = makeCounter();",
        "print(a()); print(a()); print(a());",
        "print(b());")),
      expected: "1\n2\n3\n1" },
    { name: "closures: capturing a parameter", memcheck: true, leaks: true,
      source: lines(
        "function makeAdder(int n): fn(int): int {",
        "    function add(int x): int { return x + n; }",
        "    return add;",
        "}") + "\n" + main(lines(
        "var add5 = makeAdder(5);",
        "var add10 = makeAdder(10);",
        "print(add5(1));",
        "print(add10(1));",
        "print(add5(add10(100)));")),
      expected: "6\n11\n115" },
    { name: "closures: the outer function and its inner functions share one variable", memcheck: true, leaks: true,
      source: lines(
        "function demo() {",
        "    var int x = 1;",
        "    function bump() { x = x * 10; }",
        "    bump();",
        "    print(x);",
        "    x = x + 5;",
        "    bump();",
        "    print(x);",
        "}") + "\n" + main("demo();"),
      expected: "10\n150" },
    { name: "closures: sibling inner functions share state", memcheck: true, leaks: true,
      source: lines(
        "struct Counter {",
        "    var inc: fn();",
        "    var get: fn(): int;",
        "}",
        "function makeCounter(): Counter {",
        "    var int total = 0;",
        "    function inc() { total += 2; }",
        "    function get(): int { return total; }",
        "    return Counter { inc: inc, get: get };",
        "}") + "\n" + main(lines(
        "var c = makeCounter();",
        "var inc = c.inc;",
        "inc();",
        "inc();",
        "var get = c.get;",
        "print(get());")),
      expected: "4" },
    { name: "closures: capturing a string", memcheck: true, leaks: true,
      source: lines(
        "function greeter(string name): fn(string): string {",
        "    var string punct = \"!\";",
        "    function greet(string greeting): string { return greeting + \", \" + name + punct; }",
        "    return greet;",
        "}") + "\n" + main(lines(
        "var hi = greeter(\"Ada\");",
        "print(hi(\"hello\"));",
        "print(hi(\"bye\"));")),
      expected: "hello, Ada!\nbye, Ada!" },
    { name: "closures: an inner function changing a captured string", memcheck: true, leaks: true,
      source: lines(
        "function builder(): fn(string): string {",
        "    var string text = \"\";",
        "    function add(string s): string { text = text + s; return text; }",
        "    return add;",
        "}") + "\n" + main(lines(
        "var add = builder();",
        "add(\"a\");",
        "add(\"b\");",
        "print(add(\"c\"));")),
      expected: "abc" },
    { name: "closures: capturing a float", memcheck: true, leaks: true,
      source: lines(
        "function scaler(float k): fn(float): float {",
        "    var float offset = 0.5;",
        "    function scale(float x): float { return x * k + offset; }",
        "    return scale;",
        "}") + "\n" + main(lines(
        "var s = scaler(2.0);",
        "print(s(1.5));",
        "print(s(10.0));")),
      expected: "3.5\n20.5" },
    { name: "closures: capturing function values (compose)", memcheck: true, leaks: true,
      source: lines(
        "function twice(int x): int { return x * 2; }",
        "function inc(int x): int { return x + 1; }",
        "function compose(fn(int): int f, fn(int): int g): fn(int): int {",
        "    function both(int x): int { return g(f(x)); }",
        "    return both;",
        "}") + "\n" + main(lines(
        "var h = compose(twice, inc);",
        "print(h(5));",
        "var k = compose(h, h);",
        "print(k(1));")),
      expected: "11\n7" },
    { name: "closures: an inner function called by name inside the outer one", memcheck: true, leaks: true,
      source: lines(
        "function sumTo(int n): int {",
        "    var int total = 0;",
        "    function add(int x) { total += x; }",
        "    for (var int i = 1; i <= n; i++) { add(i); }",
        "    return total;",
        "}") + "\n" + main("print(sumTo(10));"),
      expected: "55" },
    { name: "closures: a recursive inner function", memcheck: true, leaks: true,
      source: lines(
        "function fibs(int n) {",
        "    var int calls = 0;",
        "    function fib(int k): int {",
        "        calls++;",
        "        if (k < 2) { return k; }",
        "        return fib(k - 1) + fib(k - 2);",
        "    }",
        "    print(fib(n));",
        "    print(calls);",
        "}") + "\n" + main("fibs(10);"),
      expected: "55\n177" },
    { name: "closures: an inner function that uses nothing from outside", memcheck: true, leaks: true,
      source: lines(
        "function pick(): fn(int): int {",
        "    function square(int x): int { return x * x; }",
        "    return square;",
        "}") + "\n" + main(lines(
        "var f = pick();",
        "print(f(9));")),
      expected: "81" },
    { name: "closures: passed to a function that takes a function value", memcheck: true, leaks: true,
      source: lines(
        "function apply(fn(int): int f, int v): int { return f(v); }",
        "function run(int base): int {",
        "    function plus(int x): int { return x + base; }",
        "    return apply(plus, 1) + apply(plus, 2);",
        "}") + "\n" + main("print(run(100));"),
      expected: "203" },
    { name: "closures: kept in a map", memcheck: true, leaks: true,
      source: lines(
        "function adder(int n): fn(int): int {",
        "    function add(int x): int { return x + n; }",
        "    return add;",
        "}") + "\n" + main(lines(
        "var map<string, fn(int): int> ops = {};",
        "ops[\"ten\"] = adder(10);",
        "ops[\"twenty\"] = adder(20);",
        "ops[\"ten\"] = adder(11);",
        "var f = ops[\"ten\"];",
        "print(f(1));",
        "var g = ops[\"twenty\"];",
        "print(g(1));")),
      expected: "12\n21" },
    { name: "closures: kept in a struct field", memcheck: true, leaks: true,
      source: lines(
        "struct Button {",
        "    var label: string;",
        "    var onClick: fn(): int;",
        "}",
        "function counterFrom(int start): fn(): int {",
        "    var int n = start;",
        "    function next(): int { n++; return n; }",
        "    return next;",
        "}") + "\n" + main(lines(
        "var Button b = Button { label: \"ok\", onClick: counterFrom(41) };",
        "var f = b.onClick;",
        "print(f());",
        "print(f());",
        "print(b.label);")),
      expected: "42\n43\nok" },
    { name: "closures: copies of a closure share its variables", memcheck: true, leaks: true,
      source: lines(
        "function makeCounter(): fn(): int {",
        "    var int count = 0;",
        "    function next(): int { count++; return count; }",
        "    return next;",
        "}") + "\n" + main(lines(
        "var a = makeCounter();",
        "var b = a;",
        "a();",
        "print(b());",
        "a = makeCounter();",
        "print(a());",
        "print(b());")),
      expected: "2\n1\n3" },
    { name: "closures: a closure replaced in a loop frees the old one", memcheck: true, leaks: true,
      source: lines(
        "function adder(int n): fn(int): int {",
        "    function add(int x): int { return x + n; }",
        "    return add;",
        "}") + "\n" + main(lines(
        "var f = adder(0);",
        "for (var int i = 0; i < 5; i++) { f = adder(i); }",
        "print(f(100));")),
      expected: "104" },
    { name: "closures: a loop variable is shared by the closures made in the loop", memcheck: true, leaks: true,
      source: lines(
        "function zero(): int { return 0; }",
        "function last(): fn(): int {",
        "    var fn(): int f = zero;",
        "    for (var int i = 0; i < 3; i++) {",
        "        function get(): int { return i; }",
        "        f = get;",
        "    }",
        "    return f;",
        "}") + "\n" + main("var f = last();\nprint(f());"),
      expected: "3" },
    { name: "closures: a captured variable named like a global", memcheck: true, leaks: true,
      source: lines(
        "var int count = 100;",
        "function make(): fn(): int {",
        "    var int count = 0;",
        "    function next(): int { count++; return count; }",
        "    return next;",
        "}") + "\n" + main(lines(
        "var f = make();",
        "f(); f();",
        "print(f());",
        "print(count);")),
      expected: "3\n100" },
    { name: "closures: an inner function's own variable hides a captured one", memcheck: true, leaks: true,
      source: lines(
        "function outer() {",
        "    var int x = 1;",
        "    function a(): int { return x; }",
        "    function b(int x): int { return x * 2; }",
        "    print(a());",
        "    print(b(21));",
        "}") + "\n" + main("outer();"),
      expected: "1\n42" },
    { name: "closures: top-level functions as values still work",
      source: lines(
        "function twice(int x): int { return x * 2; }",
        "function apply(fn(int): int f, int v): int { return f(v); }") + "\n" + main(lines(
        "var fn(int): int h = twice;",
        "print(apply(h, 4));",
        "print(apply(twice, 5));")),
      expected: "8\n10" },

    { name: "closures: the outer function returning early still frees its variables", memcheck: true, leaks: true,
      source: lines(
        "function find(int target): int {",
        "    var int seen = 0;",
        "    function look(int x): int { seen++; return x * x; }",
        "    for (var int i = 0; i < 100; i++) {",
        "        if (look(i) == target) { return seen; }",
        "    }",
        "    return 0 - 1;",
        "}") + "\n" + main("print(find(49));\nprint(find(50));"),
      expected: "8\n-1" },
    { name: "closures: an inner function returning its sibling", memcheck: true, leaks: true,
      source: lines(
        "function pair(): fn(): fn(): int {",
        "    var int n = 7;",
        "    function get(): int { return n; }",
        "    function getter(): fn(): int { n = n * 6; return get; }",
        "    return getter;",
        "}") + "\n" + main(lines(
        "var g = pair();",
        "var h = g();",
        "print(h());")),
      expected: "42" },
    { name: "closures: a captured function value reassigned by an inner function", memcheck: true, leaks: true,
      source: lines(
        "function twice(int x): int { return x * 2; }",
        "function adder(int n): fn(int): int {",
        "    function add(int x): int { return x + n; }",
        "    return add;",
        "}",
        "function switcher(): fn(int): int {",
        "    var fn(int): int current = twice;",
        "    function call(int x): int {",
        "        var int r = current(x);",
        "        current = adder(r);",
        "        return r;",
        "    }",
        "    return call;",
        "}") + "\n" + main(lines(
        "var f = switcher();",
        "print(f(5));",
        "print(f(1));",
        "print(f(1));")),
      expected: "10\n11\n12" },
    { name: "closures: capturing bools, chars, sized ints and pointers", memcheck: true, leaks: true,
      source: lines(
        "function probe(bool on, char c, u8 small, ptr<u8> text): fn(): int {",
        "    function show(): int {",
        "        if (on) { print(c); }",
        "        small = u8(small + 250);",
        "        print(small);",
        "        return int(text[1]);",
        "    }",
        "    return show;",
        "}") + "\n" + main(lines(
        "var f = probe(true, 'x', u8(10), ptr<u8>(\"AB\"));",
        "print(f());",
        "print(f());")),
      expected: "120\n4\n66\n120\n254\n66" },
    { name: "closures: the outer function sees what a closure did after it ran", memcheck: true, leaks: true,
      source: lines(
        "function apply(fn() f) { f(); }",
        "function demo() {",
        "    var string log = \"start\";",
        "    function note() { log += \" note\"; }",
        "    apply(note);",
        "    apply(note);",
        "    print(log);",
        "}") + "\n" + main("demo();"),
      expected: "start note note" },

    { name: "closures error: functions nested two deep",
      source: lines(
        "function a() {",
        "    function b() {",
        "        function c() { }",
        "    }",
        "}") + "\n" + main("a();"),
      shouldError: true, errorMatch: /3:\d+: c: functions can only be nested one level deep/ },
    { name: "closures error: capturing an array",
      source: lines(
        "function a() {",
        "    var int[] xs = [1, 2];",
        "    function b(): int { return xs[0]; }",
        "    print(b());",
        "}") + "\n" + main("a();"),
      shouldError: true, errorMatch: /b uses xs \(int\[\]\) from a: an inner function can only use numbers, bools, chars, strings, pointers and function values/ },
    { name: "closures error: assigning a captured const",
      source: lines(
        "function a() {",
        "    const int k = 1;",
        "    function b() { k = 2; }",
        "    b();",
        "}") + "\n" + main("a();"),
      shouldError: true, errorMatch: /const/ },
    { name: "closures error: addr() of an inner function",
      source: lines(
        "function a() {",
        "    var int k = 1;",
        "    function b(): int { return k; }",
        "    print(addr(b));",
        "}") + "\n" + main("a();"),
      shouldError: true, errorMatch: /addr\(b\): an inner function can't be used as a raw address/ },
    { name: "closures error: an inner function isn't visible outside its function",
      source: lines(
        "function a() {",
        "    function b(): int { return 1; }",
        "    print(b());",
        "}") + "\n" + main("print(b());"),
      shouldError: true },
    { name: "closures error: two inner functions with the same name",
      source: lines(
        "function a() {",
        "    function b() { }",
        "    function b() { }",
        "}") + "\n" + main("a();"),
      shouldError: true, errorMatch: /Duplicate declaration: b/ },
    { name: "closures: returned in a tuple", memcheck: true, leaks: true,
      source: lines(
        "function counter(): (fn(): int, int) {",
        "    var int n = 0;",
        "    function next(): int { n++; return n; }",
        "    var f = next;",
        "    f();",
        "    return (f, 5);",
        "}") + "\n" + main(lines(
        "var r = counter();",
        "var g = r.0;",
        "print(g());",
        "print(r.1);")),
      expected: "2\n5" },
    { name: "closures: a struct field given another closure releases the old one", memcheck: true, leaks: true,
      source: lines(
        "struct Holder {",
        "    var f: fn(int): int;",
        "}",
        "function adder(int n): fn(int): int {",
        "    function add(int x): int { return x + n; }",
        "    return add;",
        "}") + "\n" + main(lines(
        "var Holder h = Holder { f: adder(1) };",
        "h.f = adder(2);",
        "var g = adder(3);",
        "h.f = g;",
        "var k = h.f;",
        "print(k(10));",
        "print(g(10));")),
      expected: "13\n13" },
    { name: "function: a function ending without return frees its locals (B72)", memcheck: true, leaks: true,
      source: `function show(string a) {\n    var string s = a + "!";\n    print(s);\n}\n` + main(`show("hi");\n show("there");`),
      expected: "hi!\nthere!" },


    // ── Maps ─────────────────────────────────────────────────────────────

    { name: "map: string keys set, get, overwrite",
      source: main(lines("var map<string, int> ages = {};", "ages[\"ann\"] = 3;", "ages[\"bob\"] = 5;", "ages[\"ann\"] = 4;", "print(ages[\"ann\"] + ages[\"bob\"]);", "print(ages.len());")),
      expected: "9\n2", memcheck: true, leaks: true },
    { name: "map: has and remove",
      source: main(lines("var map<string, int> m = {\"a\": 1, \"b\": 2};", "print(m.has(\"b\"));", "print(m.has(\"z\"));", "m.remove(\"b\");", "print(m.has(\"b\"));", "print(m.len());")),
      expected: "1\n0\n0\n1", memcheck: true, leaks: true },
    { name: "map: int keys with string values",
      source: main(lines("var map<int, string> names = { 1: \"one\", 2: inttostr(22) };", "names[3] = \"three\";", "names[1] = \"uno\";", "print(names[1] + names[2] + names[3]);")),
      expected: "uno22three", memcheck: true, leaks: true },
    { name: "map: for-in over keys",
      source: main(lines("var map<int, int> m = { 1: 10, 2: 20, 3: 30 };", "var total = 0;", "for (k in m) { total += k * 100 + m[k]; }", "print(total);")),
      expected: "660", memcheck: true, leaks: true },
    { name: "map: struct values are replaced and freed",
      source: lines("struct P {", "    var name: string;", "}") + "\n" +
              main(lines("var map<string, P> people = {};", "people[\"a\"] = P { name: \"alice\" };", "people[\"a\"] = P { name: inttostr(7) };", "print(people[\"a\"].name);")),
      expected: "7", memcheck: true, leaks: true },
    { name: "map: char keys and float values",
      source: main(lines("var map<char, float> f = {};", "f['x'] = 1.5;", "f['y'] = 2;", "print(f['x'] * 2 + f['y']);")),
      expected: "5", memcheck: true, leaks: true },
    { name: "map: array values can be pushed to",
      source: main(lines("var map<string, int[]> lists = {};", "lists[\"q\"] = [1, 2, 3];", "lists[\"q\"].push(4);", "print(lists[\"q\"].len());")),
      expected: "4", memcheck: true, leaks: true },
    { name: "map: keys() returns a new array",
      source: main(lines("var map<string, int> m = {\"only\": 1};", "var string[] ks = m.keys();", "print(ks[0]);", "print(ks.len());")),
      expected: "only\n1", memcheck: true, leaks: true },
    { name: "map: nested maps",
      source: main(lines("var map<string, map<string, int>> nested = {};", "nested[\"x\"] = {};", "nested[\"x\"][\"y\"] = 9;", "nested[\"x\"][\"z\"] = nested[\"x\"][\"y\"] + 1;", "print(nested[\"x\"][\"z\"]);")),
      expected: "10", memcheck: true, leaks: true },
    { name: "map: many keys (growing the table)",
      source: main(lines("var map<int, int> m = {};", "var i = 0;", "while (i < 1000) {", "    m[i * 7] = i;", "    i++;", "}", "print(m.len());", "print(m[6993]);", "print(m.has(6994));")),
      expected: "1000\n999\n0", memcheck: true, leaks: true },
    { name: "map: a missing key is a runtime error",
      source: main(lines("var map<string, int> m = {};", "print(m[\"missing\"]);")),
      expected: "", exitCode: 1, stderrMatch: /Error: key not found in map/ },
    { name: "map: a key of the wrong type is an error",
      source: main(lines("var map<string, int> m = {};", "m[3] = 1;")), shouldError: true, errorMatch: /keys are string, not int/ },
    { name: "map: struct keys are an error",
      source: lines("struct P {", "    var n: int;", "}") + "\n" + main(`var map<P, int> m = {};`), shouldError: true, errorMatch: /keys must be int, float, char, bool or string/ },
    { name: "map: a map passed to a function is changed in place",
      source: `function add(map<string, int> m, string k) { m[k] = len(k); return 0; }\n` + main(lines("var map<string, int> m = {};", "add(m, \"abc\");", "add(m, \"de\");", "print(m[\"abc\"] + m[\"de\"]);")),
      expected: "5", memcheck: true, leaks: true },

    { name: "map: map parameters on methods and in fn types",
      source: lines("struct Reg {", "    var n: int;", "    fn put(map<string, int> m, string k): int { m[k] = this.n; return m.len(); }", "}",
                    "function count(map<string, int> m): int { return m.len(); }") + "\n" +
              main(lines("var map<string, int> m = {};", "var r = Reg { n: 7 };", "print(r.put(m, \"z\"));", "var fn(map<string, int>): int c = count;", "print(c(m) + m[\"z\"]);")),
      expected: "1\n8", memcheck: true, leaks: true },
    { name: "map: struct fields holding maps",
      source: lines("struct Inv {", "    var items: map<string, int>;", "    var tags: map<int, string> = {};", "}") + "\n" +
              main(lines("var inv = Inv { items: {\"a\": 1} };", "inv.items[\"b\"] = 2;", "inv.tags[1] = inttostr(5);", "print(inv.items.len());", "print(inv.tags[1]);",
                         "var Inv[] all = [];", "all.push(Inv { items: {} });", "all[0].items[\"q\"] = 3;", "print(all[0].items[\"q\"]);")),
      expected: "2\n5\n3", memcheck: true, leaks: true },

    // ── Declared return types ────────────────────────────────────────────

    { name: "return type: float to int truncates",
      source: `function whole(float f): int { return f; }\n` + main(lines("print(whole(3.9));", "print(whole(-2.5) * 10);")), expected: "3\n-20" },
    { name: "return type: int to float widens",
      source: `function asf(int n): float { return n; }\n` + main(`print(asf(3) / 2);`), expected: "1.5" },
    { name: "return type: a string return",
      source: `function greet(string n): string { return "hi " + n; }\n` + main(`print(greet("bo"));`), expected: "hi bo", memcheck: true, leaks: true },
    { name: "return type: an array return",
      source: `function mk(int n): int[] { var int[] a = []; var i = 0; while (i < n) { a.push(i); i++; } return a; }\n` + main(`print(mk(3).len());`),
      expected: "3", memcheck: true, leaks: true },
    { name: "return type: a struct return",
      source: lines("struct P {", "    var n: int;", "}", "function mk(int n): P { return P { n: n }; }") + "\n" + main(`print(mk(8).n);`),
      expected: "8", memcheck: true, leaks: true },
    { name: "return type: a mismatched return is an error",
      source: `function f(): int { return "x"; }\n` + main(`print(f());`), shouldError: true },
    { name: "return type: on a method",
      source: lines("struct P {", "    var n: int;", "    fn half(): float { return this.n / 2.0; }", "}") + "\n" + main(lines("var p = P { n: 3 };", "print(p.half());")),
      expected: "1.5" },
    { name: "return type: a bool return",
      source: `function even(int n): bool { return n % 2 == 0; }\n` + main(lines("print(even(4));", "print(even(3));")), expected: "true\nfalse" },
    { name: "return type: void functions can't return a value",
      source: `function f(): void { return 1; }\n` + main(`f();`), shouldError: true },

    // ── A local or parameter named like a global (B68) ──────────────────
    { name: "shadow: assigning a parameter named like a global leaves the global alone (B68)",
      source: `var int g = 1;\nfunction set(int g) {\n    g = g + 5;\n    return g;\n}\n` + main(`print(set(10));\n print(g);`), expected: "15\n1" },
    { name: "shadow: passing an argument to a parameter named like a global leaves the global alone (B68)",
      source: `var int colour = 15;\nfunction show(int colour) {\n    return colour;\n}\n` + main(`print(show(79));\n print(colour);`), expected: "79\n15" },
    { name: "shadow: a local named like a global is its own variable (B68)",
      source: `var int g = 1;\nfunction f() {\n    var int g = 50;\n    g++;\n    return g;\n}\n` + main(`print(f());\n print(g);`), expected: "51\n1" },
    { name: "shadow: the global is used until the local is declared, and again after its block (B68)",
      source: `var int g = 1;\nfunction f() {\n    print(g);\n    if (true) {\n        var int g = 2;\n        g += 10;\n        print(g);\n    }\n    g = g + 100;\n    print(g);\n    return 0;\n}\n` + main(`f();\n print(g);`), expected: "1\n12\n101\n101" },
    { name: "shadow: a local's initial value can read the global of the same name (B68)",
      source: `var int g = 7;\nfunction f() {\n    if (true) {\n        var int g = g * 2;\n        print(g);\n    }\n    return 0;\n}\n` + main(`f();\n print(g);`), expected: "14\n7" },
    { name: "shadow: for and for-in loop variables named like globals (B68)",
      source: `var int i = 99;\nvar int x = 42;\n` + main(`var int total = 0;\n for (var int i = 0; i < 3; i++) {\n total += i;\n }\n for (x in [5, 6]) {\n total += x;\n }\n print(total);\n print(i);\n print(x);`), expected: "14\n99\n42" },
    { name: "shadow: string and array locals named like globals keep memory right (B68)",
      source: `var string s = "global";\nvar int[] a = [1, 2];\nfunction f(string s) {\n    s = s + "!";\n    var int[] a = [7, 8, 9];\n    a.push(10);\n    print(a.len());\n    return s;\n}\n` + main(`print(f("local"));\n print(s);\n print(a.len());`), expected: "4\nlocal!\nglobal\n2" },
    { name: "shadow: returning a local array named like a global is returning the local (B68)",
      source: `var int[] a = [1];\nfunction f() {\n    var int[] a = [1, 2];\n    return a;\n}\n` + main(`print(f().len());\n print(a.len());`), expected: "2\n1" },
    { name: "shadow: a fn value parameter named like a global (B68)",
      source: `var int f = 3;\nfunction double(int x): int {\n    return x * 2;\n}\nfunction apply(fn(int): int f, int v) {\n    return f(v);\n}\n` + main(`print(apply(double, 21));\n print(f);`), expected: "42\n3" },
    { name: "shadow: a method parameter named like a global (B68)",
      source: `var int size = 5;\nstruct Box {\n    var n: int;\n    fn grow(int size) {\n        this.n = this.n + size;\n        size = 0;\n        return this.n;\n    }\n}\n` + main(`var b = Box { n: 1 };\n print(b.grow(10));\n print(size);`), expected: "11\n5" },

    { name: "fn value: two functions copying a global fn value into the same local name (B69)",
      source: `function nothing(u8 n): int {\n    return 0;\n}\nfunction tick(u8 n): int {\n    print(n);\n    return 0;\n}\nvar fn(u8): int slot = nothing;\nfunction reg(fn(u8): int handler) {\n    slot = handler;\n    return 0;\n}\nfunction fire_a() {\n    var fn(u8): int handler = slot;\n    handler(1);\n    return 0;\n}\nfunction fire_b() {\n    var fn(u8): int handler = slot;\n    handler(2);\n    return 0;\n}\n` + main(`fire_a();\n reg(tick);\n fire_a();\n fire_b();`), expected: "1\n2" },
    { name: "string: two functions copying a global string into the same local name (B69)",
      source: `var string g = "start";\nfunction set(string s) {\n    g = s;\n    return 0;\n}\nfunction show_a() {\n    var string s = g;\n    print(s);\n    return 0;\n}\nfunction show_b() {\n    var string s = g;\n    print(s + "!");\n    return 0;\n}\n` + main(`show_a();\n set("next");\n show_a();\n show_b();`), expected: "start\nnext\nnext!" },

    { name: "match: a string subject is compared by its text (B70)",
      source: `function pick(string word) {\n    match (word) {\n        "help" => { print(1); }\n        "mem" => { print(2); }\n        _ => { print(0); }\n    }\n    return 0;\n}\n` + main(`pick("mem");\n pick("help");\n pick("nope");\n var string built = "me" + "m";\n pick(built);\n pick(str_lower("HELP"));`), expected: "2\n1\n0\n2\n1" },
    { name: "match: a string returned from a function (B70)",
      source: `function command(): string {\n    return "clear";\n}\n` + main(`match (command()) {\n "help" => { print(1); }\n "clear" => { print(2); }\n _ => { print(0); }\n }`), expected: "2" },
    { name: "match: numbers and chars still compare by value (B70)",
      source: main(`var int n = 3;\n match (n) {\n 1 => { print(1); }\n 3 => { print(3); }\n _ => { print(0); }\n }\n var int c = 'b';\n match (c) {\n 'a' => { print(10); }\n 'b' => { print(20); }\n _ => { print(0); }\n }`), expected: "3\n20" },

    // ── Regressions found while adding the features above ────────────────

    { name: "regress: folding keeps full 64-bit precision (B55)",
      source: main(lines("print(-9007199254740993);", "print(9007199254740993 > 9007199254740992);")), expected: "-9007199254740993\ntrue" },
    { name: "regress: a variable used only in a string literal (B56)",
      source: main(lines("var int x = 5;", "print(\"x\");")), expected: "x" },
    { name: "regress: substrings inside a function (B57)",
      source: lines("function mid(string s): string {", "    var string a = s[1..3];", "    var string b = s[0..1];", "    return b + a;", "}") + "\n" + main(`print(mid("hello"));`),
      expected: "hel", memcheck: true, leaks: true },
    { name: "regress: a character of a string array element (B58)",
      source: main(lines("var string[] w = [\"hi\", \"yo\"];", "print(w[1][0]);", "print(w[0][1]);")), expected: "121\n105", memcheck: true, leaks: true },
    { name: "regress: for-in over a call (B59)",
      source: `function arr(): int[] { return [4, 5, 6]; }\n` + main(lines("var s = 0;", "for (x in arr()) { s += x; }", "print(s);")), expected: "15", memcheck: true, leaks: true },
    { name: "regress: a local can share a function's name",
      source: `function double(int x): int { return x * 2; }\n` + main(lines("var string s = \"hello\";", "var int len = len(s);", "var int double = double(len);", "print(len);", "print(double);", "print(len(\"ab\"));")),
      expected: "5\n10\n2" },

    // ── Low level: sized integers, bitwise operators, pointers, packed structs, ports, extern fn ──
    { name: "pointer: ptr<u8>(literal) in a variable points at the literal, no copy (B66)",
      source: main(`var ptr<u8> p = ptr<u8>("hi");\n print(p[0]);\n print(p[1]);\n print(p[2]);\n var q = ptr<u8>("x");\n print(q[0]);\n p = ptr<u8>("ok");\n print(p[1]);`), expected: "104\n105\n0\n120\n107" },

    // sized integers
    { name: "sized: u8 wraps on += and ++",
      source: main(lines("var u8 a = 250;", "a += 10;", "print(a);", "var u8 c = 255;", "c++;", "print(c);", "var u8 d = 0;", "d--;", "print(d);")),
      expected: "4\n0\n255" },
    { name: "sized: i8 and i16 wrap with their sign",
      source: main(lines("var i8 s = -100;", "s -= 100;", "print(s);", "var i16 w = 32767;", "w++;", "print(w);")),
      expected: "56\n-32768" },
    { name: "sized: casts cut values to size",
      source: main(lines("print(u16(70000));", "print(i32(0xFFFFFFFF));", "print(u8(-1));", "print(i8(200));", "print(u32(-1));", "print(int(u8(511)));")),
      expected: "4464\n-1\n255\n-56\n4294967295\n255" },
    { name: "sized: arithmetic is done at full width",
      source: main(lines("var u8 a = 200;", "var u8 b = 100;", "var int sum = a + b;", "print(sum);", "var u8 attr = 0x0F;", "print(attr << 8);")),
      expected: "300\n3840" },
    { name: "sized: literals that fit are accepted",
      source: main(lines("var u8 a = 0xFF;", "var i16 b = -32768;", "var u32 c = 0xFFFFFFFF;", "var i8 d = -128;", "var u8 e = 'A';", "print(a);", "print(b);", "print(c);", "print(d);", "print(e);")),
      expected: "255\n-32768\n4294967295\n-128\n65" },
    { name: "sized: smaller values widen without a cast",
      source: main(lines("var u8 a = 200;", "var u16 b = a;", "var int c = b;", "var i16 d = a;", "var i8 e = -5;", "var i32 f = e;", "var float g = a;", "print(b + c + d);", "print(f);", "print(g);")),
      expected: "600\n-5\n200" },
    { name: "sized: an int into a u8 needs a cast",
      source: main(lines("var int x = 5;", "var u8 b = x;")), shouldError: true, errorMatch: /declared u8, inferred int \(use u8\(\.\.\.\) to convert\)/ },
    { name: "sized: a literal that doesn't fit is an error",
      source: main(`var u8 b = 300;`), shouldError: true, errorMatch: /300 doesn't fit: a u8 holds 0 to 255/ },
    { name: "sized: a signed value doesn't go into an unsigned one",
      source: main(lines("var i8 e = -5;", "var u8 b = e;")), shouldError: true, errorMatch: /declared u8, inferred i8/ },
    { name: "sized: u64 compares, divides and shifts unsigned",
      source: main(lines("var u64 huge = 0xFFFFFFFFFFFFFFFF;", "print(huge > 5);", "print(huge / 2 > 0);", "print(huge % 10);", "print(huge >> 60);", "var u64 small = 3;", "print(small < huge);")),
      expected: "true\ntrue\n5\n15\ntrue" },
    { name: "sized: parameters and return types",
      source: `function add8(u8 a, u8 b): u8 { return u8(a + b); }\nfunction widen(i8 x): int { return x; }\n` +
              main(lines("print(add8(200, 100));", "print(widen(-3));", "var u8 r = add8(1, 2);", "print(r);")),
      expected: "44\n-3\n3" },
    { name: "sized: for loop counter, match, array and struct field",
      source: `struct Cell {\n    var ch: u8;\n    var attr: u8;\n}\n` +
              main(lines("var total = 0;", "for (var u8 i = 250; i != 4; i++) { total += 1; }", "print(total);",
                         "var u8 k = 2;", "match (k) {", "    2 => { print(20); }", "    _ => { print(0); }", "}",
                         "var u8[] bytes = [1, 2, 255];", "print(bytes[2]);",
                         "var c = Cell { ch: 'A', attr: 0x0F };", "c.attr += 0xF1;", "print(c.ch);", "print(c.attr);")),
      expected: "10\n20\n255\n65\n0", memcheck: true, leaks: true },

    // bitwise operators
    { name: "bitwise: & | ^ ~ on ints",
      source: main(lines("print(12 & 10);", "print(12 | 10);", "print(12 ^ 10);", "print(~0);", "var a = 0xF0;", "print(a & 0x3C);", "print(~a & 0xFF);")),
      expected: "8\n14\n6\n-1\n48\n15" },
    { name: "bitwise: shifts; >> keeps the sign of an int",
      source: main(lines("var one = 1;", "print(one << 40);", "var neg = -8;", "print(neg >> 1);", "var x = 256;", "print(x >> 4);")),
      expected: "1099511627776\n-4\n16" },
    { name: "bitwise: C precedence",
      source: main(lines("var a = 1;", "var b = 2;", "print(a + b << 3);", "print(a | b & 0);", "print(a ^ b == 3);", "print((a ^ b) == 3);", "print(1 < 2 == 1);")),
      expected: "24\n1\n1\ntrue\ntrue" },
    { name: "bitwise: compound assignment",
      source: main(lines("var f = 0;", "f |= 0x80;", "f |= 1;", "f &= 0x81;", "f ^= 0x01;", "print(f);", "f <<= 2;", "print(f);", "f >>= 3;", "print(f);")),
      expected: "128\n512\n64" },
    { name: "bitwise: constants fold",
      source: main(lines("print((1 << 3) | 1);", "print(0x0F00 + 'A');", "print(~0x0F & 0xFF);")),
      expected: "9\n3905\n240" },
    { name: "bitwise: floats are an error",
      source: main(`print(1.5 & 3);`), shouldError: true, errorMatch: /'&' needs whole numbers, not float/ },

    // pointers (memory from malloc through extern fn)
    { name: "ptr: read and write each size",
      source: MEM + main(lines("var ptr<u8> m = malloc(32);", "var ptr<u16> w = ptr<u16>(m);", "w[0] = 0x1234;", "print(m[0]);", "print(m[1]);",
                               "var ptr<u32> d = ptr<u32>(m + 4);", "d[0] = 0xDEADBEEF;", "print(d[0]);", "var ptr<u64> q = ptr<u64>(m + 8);",
                               "q[1] = 0xFFFFFFFFFFFFFFFF;", "print(q[1] > 1);", "free(m);")),
      expected: "52\n18\n3735928559\ntrue", memcheck: true, leaks: true },
    { name: "ptr: signed types are sign-extended",
      source: MEM + main(lines("var ptr<u8> m = malloc(8);", "m[0] = 200;", "var ptr<i8> s = ptr<i8>(m);", "print(s[0]);",
                               "var ptr<i16> s16 = ptr<i16>(m);", "s16[1] = -2;", "print(s16[1]);", "var ptr<u16> u16s = ptr<u16>(m);", "print(u16s[1]);", "free(m);")),
      expected: "-56\n-2\n65534", memcheck: true, leaks: true },
    { name: "ptr: p + n and p++ move by whole elements",
      source: MEM + main(lines("var ptr<u8> m = malloc(32);", "var ptr<u64> q = ptr<u64>(m);", "q[0] = 10;", "q[1] = 20;", "q[2] = 30;",
                               "var ptr<u64> r = q + 1;", "print(r[0]);", "r++;", "print(r[0]);", "r -= 2;", "print(r[0]);",
                               "print(u64(q + 3) - u64(q));", "free(m);")),
      expected: "20\n30\n10\n24", memcheck: true, leaks: true },
    { name: "ptr: comparisons and a literal address",
      source: MEM + main(lines("var ptr<u8> m = malloc(4);", "var ptr<u8> end = m + 4;", "print(end > m);", "print(m == m + 0);",
                               "var ptr<u8> nothing = 0;", "print(nothing == 0);", "print(m != 0);", "free(m);")),
      expected: "true\ntrue\ntrue\ntrue", memcheck: true, leaks: true },
    { name: "ptr: a pointer to pointers",
      source: MEM + main(lines("var ptr<u8> m = malloc(32);", "var ptr<ptr<u8>> table = ptr<ptr<u8>>(m);", "table[0] = m + 16;",
                               "var ptr<u8> inner = table[0];", "inner[0] = 7;", "print(m[16]);", "free(m);")),
      expected: "7", memcheck: true, leaks: true },
    { name: "ptr: pointers as parameters, return values and globals",
      source: MEM + `var ptr<u8> BUF = 0;\nfunction at(ptr<u8> p, int i): ptr<u8> { return p + i; }\nfunction fill(ptr<u8> p, int n, u8 v) {\n    var i = 0;\n    while (i < n) {\n        p[i] = v;\n        i++;\n    }\n    return 0;\n}\n` +
              main(lines("BUF = malloc(16);", "fill(BUF, 16, 9);", "var ptr<u8> p = at(BUF, 3);", "p[0] = 1;", "print(BUF[2] + BUF[3] + BUF[4]);", "free(BUF);")),
      expected: "19", memcheck: true, leaks: true },
    { name: "ptr: every read happens (reads through pointers aren't merged)",
      source: MEM + main(lines("var ptr<u8> m = malloc(4);", "var ptr<u8> alias = m;", "m[0] = 1;", "var x = alias[0];", "m[0] = 2;", "var y = alias[0];",
                               "print(x);", "print(y);", "var total = 0;", "var i = 0;", "while (i < 3) {", "    m[0] += 1;", "    total += alias[0];", "    i++;", "}", "print(total);", "free(m);")),
      expected: "1\n2\n12", memcheck: true, leaks: true },
    { name: "ptr: mismatched pointer types need a cast",
      source: main(lines("var ptr<u8> p = 0x1000;", "var ptr<u16> q = p;")), shouldError: true, errorMatch: /declared ptr<u16>, inferred ptr<u8> \(use ptr<u16>\(\.\.\.\) to convert\)/ },
    { name: "ptr: an int variable isn't an address without a cast",
      source: main(lines("var int a = 4096;", "var ptr<u8> p = a;")), shouldError: true, errorMatch: /use ptr<u8>\(\.\.\.\) to convert/ },
    { name: "ptr: can't point at a string or a regular struct",
      source: `struct S {\n    var n: int;\n}\n` + main(lines("var ptr<string> p = 0x1000;", "var ptr<S> q = 0x1000;")), shouldError: true,
      errorMatch: /ptr<string>: a pointer can point at[^\n]*\nError: [^\n]*ptr<S>: S isn't a packed struct/ },
    { name: "ptr: only whole numbers add to a pointer",
      source: main(lines("var ptr<u8> p = 0x1000;", "var ptr<u8> q = p + p;")), shouldError: true, errorMatch: /Can't use '\+' on ptr<u8> and ptr<u8>/ },
    { name: "ptr: an index must be a whole number",
      source: main(lines("var ptr<u8> p = 0x1000;", "print(p[1.5]);")), shouldError: true, errorMatch: /A pointer index must be a whole number, not float/ },

    // packed structs
    { name: "packed: sizeof and field offsets",
      source: `packed struct Entry {\n    var low: u16;\n    var sel: u16;\n    var ist: u8;\n    var flags: u8;\n    var mid: u16;\n    var high: u32;\n    var zero: u32;\n}\n` +
              main(lines("print(sizeof(Entry));", "var ptr<Entry> e = 0x1000;", "print(u64(addr(e.flags)) - 0x1000);", "print(u64(addr(e[2].high)) - 0x1000);",
                         "print(sizeof(u16) + sizeof(ptr<u8>) + sizeof(int) + sizeof(i32));")),
      expected: "16\n5\n40\n22" },
    { name: "packed: write and read fields through a pointer",
      source: MEM + `packed struct Entry {\n    var low: u16;\n    var sel: u16;\n    var ist: u8;\n    var flags: u8;\n    var mid: u16;\n    var high: u32;\n    var zero: u32;\n}\n` +
              main(lines("var ptr<u8> m = malloc(64);", "var ptr<Entry> idt = ptr<Entry>(m);", "idt[1].low = 0xBEEF;", "idt[1].flags = 0x8E;", "idt[1].high = 0xFFFFFFFF;",
                         "print(idt[1].low);", "print(idt[1].flags);", "print(idt[1].high);", "print(m[16]);", "print(m[21]);", "free(m);")),
      expected: "48879\n142\n4294967295\n239\n142", memcheck: true, leaks: true },
    { name: "packed: p.field is p[0].field",
      source: MEM + `packed struct Ptr {\n    var limit: u16;\n    var base: u64;\n}\n` +
              main(lines("var ptr<u8> m = malloc(16);", "var ptr<Ptr> r = ptr<Ptr>(m);", "r.limit = 4095;", "r.base = 0x1000;", "print(sizeof(Ptr));",
                         "print(r[0].limit);", "print(r.base);", "print(m[2]);", "free(m);")),
      expected: "10\n4095\n4096\n0", memcheck: true, leaks: true },
    { name: "packed: nested packed structs are laid out inline",
      source: MEM + `packed struct Inner {\n    var a: u8;\n    var b: u16;\n}\npacked struct Outer {\n    var tag: u8;\n    var inner: Inner;\n    var last: i16;\n}\n` +
              main(lines("print(sizeof(Outer));", "var ptr<u8> m = malloc(16);", "var ptr<Outer> o = ptr<Outer>(m);", "o.inner.b = 0x0102;", "o.last = -2;",
                         "print(m[2]);", "print(m[3]);", "print(o.last);", "print(o.inner.b);", "free(m);")),
      expected: "6\n2\n1\n-2\n258", memcheck: true, leaks: true },
    { name: "packed: compound assignment on a field wraps",
      source: MEM + `packed struct Flags {\n    var f: u8;\n}\n` +
              main(lines("var ptr<u8> m = malloc(4);", "var ptr<Flags> p = ptr<Flags>(m);", "p.f = 0x80;", "p.f |= 0x0E;", "print(p.f);", "p.f += 0x80;", "print(p.f);", "free(m);")),
      expected: "142\n14", memcheck: true, leaks: true },
    { name: "packed: unknown field",
      source: `packed struct P {\n    var a: u8;\n}\n` + main(lines("var ptr<P> p = 0x1000;", "p.b = 1;")), shouldError: true, errorMatch: /Unknown field 'b' on packed struct 'P'/ },
    { name: "packed: a whole struct isn't a value",
      source: `packed struct P {\n    var a: u8;\n}\n` + main(lines("var ptr<P> p = 0x1000;", "var x = p[0];")), shouldError: true, errorMatch: /A whole P can't be read as a value/ },
    { name: "packed: fields must have a size",
      source: `packed struct P {\n    var s: string;\n}\n` + main(`print(1);`), shouldError: true, errorMatch: /Field s of packed struct P can't be string/ },
    { name: "packed: can't contain itself",
      source: `packed struct P {\n    var a: u8;\n    var p: P;\n}\n` + main(`print(1);`), shouldError: true, errorMatch: /packed struct P contains itself/ },
    { name: "packed: only fields, no defaults",
      source: `packed struct P {\n    var a: u8 = 1;\n}\n` + main(`print(1);`), shouldError: true, errorMatch: /packed struct fields can't have defaults/ },

    // addr and sizeof
    { name: "addr: a global's address",
      source: `var int counter = 7;\nvar u8 small = 1;\n` + main(lines("var ptr<int> p = ptr<int>(addr(counter));", "p[0] = p[0] + 1;", "print(counter);",
                         "var ptr<u8> s = ptr<u8>(addr(small));", "s[0] = 200;", "print(small);")),
      expected: "8\n200" },
    { name: "addr: a function's address",
      source: `function twice(int x): int { return x * 2; }\n` + main(lines("var u64 a = addr(twice);", "print(a != 0);", "print(a == addr(twice));")),
      expected: "true\ntrue" },
    { name: "addr: a local variable has no lasting address",
      source: main(lines("var int x = 5;", "print(addr(x));")), shouldError: true, errorMatch: /addr\(x\): x is a local variable/ },
    { name: "sizeof: basic types",
      source: main(lines("print(sizeof(u8));", "print(sizeof(i16));", "print(sizeof(u32));", "print(sizeof(u64));", "print(sizeof(int));", "print(sizeof(ptr<u8>));", "print(sizeof(char));")),
      expected: "1\n2\n4\n8\n8\n8\n1" },
    { name: "sizeof: a type without a size is an error",
      source: main(`print(sizeof(string));`), shouldError: true, errorMatch: /sizeof\(string\): only sized integers/ },

    // extern fn
    { name: "extern: malloc, memset and free from C",
      source: MEM + `extern fn memset(ptr<u8> p, int c, u64 n): ptr<u8>;\n` +
              main(lines("var ptr<u8> m = malloc(8);", "var ptr<u8> same = memset(m, 0x41, 8);", "print(same == m);", "print(m[7]);", "free(m);")),
      expected: "true\n65", memcheck: true, leaks: true },
    { name: "extern: a small return type is cut to size",
      source: `extern fn abs(int x): u8;\n` + main(lines("print(abs(-300));", "var u8 r = abs(-5);", "print(r);")),
      expected: "44\n5", libc: true },
    { name: "extern: arguments are checked",
      source: `extern fn f(u8 x): int;\n` + main(lines("var int big = 300;", "print(f(big));")), shouldError: true, errorMatch: /Argument 1 of f should be u8, not int/ },
    { name: "extern: only numbers and pointers cross",
      source: `extern fn f(string s);\n` + main(`print(1);`), shouldError: true, errorMatch: /Parameter s of extern fn f can't be string/ },
    { name: "extern: no body",
      source: `extern fn f(int x): int { return x; }\n` + main(`print(1);`), shouldError: true, errorMatch: /an extern function has no body/ },

    // port I/O (the instructions need ring 0, so these only check types; IRTests.js checks the assembly)
    { name: "ports: inb returns a u8",
      source: main(lines("var u8 x = 0;", "if (x == 1) {", "    var u8 sc = inb(0x60);", "    var u32 l = inl(0xCF8);", "    outw(0x1F0, u16(sc));", "    outl(0xCF8, l);", "}", "print(x);")),
      expected: "0" },
    { name: "ports: outb's value must be a u8",
      source: main(lines("var int v = 5;", "outb(0x20, v);")), shouldError: true, errorMatch: /Argument 2 of outb should be u8, not int \(use u8\(\.\.\.\) to convert\)/ },
    { name: "ports: a port number that doesn't fit",
      source: main(`outb(70000, 1);`), shouldError: true, errorMatch: /70000 doesn't fit: a u16 holds 0 to 65535/ },
    { name: "ports: inw into a u8 needs a cast",
      source: main(lines("var u8 x = 0;", "if (x == 1) { var u8 w = inw(0x1F0); }")), shouldError: true, errorMatch: /declared u8, inferred u16/ },

    // globals set to a plain number hold it from the start (B62)
    { name: "globals: a number global is set before other globals are set up (B62)",
      source: `var int[] SQUARES = make_squares();\nvar int COUNT = 4;\nvar ptr<u8> BASE = 0x1000;\nfunction make_squares(): int[] {\n    var int[] xs = [];\n    var i = 0;\n    while (i < COUNT) {\n        xs.push(i * i);\n        i++;\n    }\n    return xs;\n}\n` +
              main(lines("print(SQUARES.len());", "print(SQUARES[3]);", "print(u64(BASE));", "COUNT = COUNT + 1;", "print(COUNT);")),
      expected: "4\n9\n4096\n5", memcheck: true, leaks: true },

    // interrupt fn (the handlers themselves run in QEMU: KernelTests.js)
    { name: "interrupt fn: compiles, and addr() gives its entry point",
      source: `interrupt fn on_tick(ptr<InterruptFrame> frame) {\n    return 0;\n}\ninterrupt fn on_fault(ptr<InterruptFrame> frame, u64 error_code) {\n    print(frame.rip + error_code);\n    return 0;\n}\n` +
              main(lines("print(addr(on_tick) != 0);", "print(addr(on_tick) != addr(on_fault));", "print(sizeof(InterruptFrame));")),
      expected: "true\ntrue\n40" },
    { name: "interrupt fn: can't be called from L",
      source: `interrupt fn on_tick(ptr<InterruptFrame> frame) {\n    return 0;\n}\n` + main(`on_tick(0);`), shouldError: true,
      errorMatch: /on_tick is an interrupt fn: the CPU calls it \(put addr\(on_tick\) in the IDT\), L code can't/ },
    { name: "interrupt fn: isn't a function value",
      source: `interrupt fn on_tick(ptr<InterruptFrame> frame) {\n    return 0;\n}\n` + main(`var f = on_tick;`), shouldError: true,
      errorMatch: /on_tick is an interrupt fn: use addr\(on_tick\) for its address/ },
    { name: "interrupt fn: takes a frame and optionally an error code",
      source: `interrupt fn bad(int x) {\n    return 0;\n}\n` + main(`print(1);`), shouldError: true,
      errorMatch: /interrupt fn bad takes \(ptr<InterruptFrame> frame\)/ },
    { name: "interrupt fn: no more than frame and error code",
      source: `interrupt fn bad(ptr<InterruptFrame> f, u64 e, u64 extra) {\n    return 0;\n}\n` + main(`print(1);`), shouldError: true,
      errorMatch: /interrupt fn bad takes/ },
    { name: "interrupt fn: the frame's fields can be changed",
      source: MEM + `interrupt fn h(ptr<InterruptFrame> frame) {\n    return 0;\n}\n` +
              main(lines("var ptr<InterruptFrame> f = ptr<InterruptFrame>(malloc(40));", "f.rip = 100;", "f.rip += 2;", "f.ss = 0x10;", "print(f.rip);", "print(f.ss);", "free(ptr<u8>(f));")),
      expected: "102\n16", memcheck: true, leaks: true },

    // ── Allocator stress (also run with --nolibc to check runtime/nolibc.c's allocator) ──

    { name: "alloc: strings of many sizes, some removed along the way",
      source: `main() {
    var string[] words = [];
    var i = 0;
    while (i < 3000) {
        var string w = "";
        var j = 0;
        while (j < i % 37) {
            w = w + chartostr('a' + (i + j) % 26);
            j++;
        }
        words.push(w);
        if (i % 3 == 0 && words.len() > 5) {
            words.remove(words.len() / 2);
        }
        i++;
    }
    var total = 0;
    for (w in words) {
        total += len(w);
        if (len(w) > 0) { total += w[len(w) - 1]; }
    }
    print(words.len());
    print(total);
    return 0;
}
`,
      expected: "2002\n249150",
      memcheck: true, leaks: true },
    { name: "alloc: an array grown past the allocator's chunk size, and an 8 MB array",
      source: `main() {
    var int[] big = [];
    var i = 0;
    while (i < 300000) {
        big.push(i * 3);
        i++;
    }
    print(big.len());
    print(big[0] + big[150000] + big[299999]);
    var int[] huge = new int[1000000];
    huge[999999] = 7;
    huge[0] = 5;
    print(huge[0] + huge[999999] + huge[500000]);
    return 0;
}
`,
      expected: "300000\n1349997\n12",
      memcheck: true, leaks: true },
    { name: "alloc: arrays of many sizes freed and replaced out of order",
      source: `main() {
    var int[][] rows = [];
    var i = 0;
    while (i < 500) {
        var int[] r = new int[(i * 7) % 90 + 1];
        r[0] = i;
        r[r.len() - 1] = i * 2;
        rows.push(r);
        i++;
    }
    var k = 0;
    while (k < 200) {
        var int[] gone = rows.remove((k * 13) % rows.len());
        k++;
    }
    var j = 0;
    while (j < 200) {
        var int[] r = new int[(j * 11) % 60 + 2];
        r[0] = 1000 + j;
        r[r.len() - 1] = j;
        rows.insert(j % rows.len(), r);
        j++;
    }
    var sum = 0;
    for (r in rows) { sum += r[0] + r[r.len() - 1] + r.len(); }
    print(rows.len());
    print(sum);
    return 0;
}
`,
      expected: "500\n489170",
      memcheck: true, leaks: true },
    { name: "alloc: a map's keys and values replaced and removed over several rounds",
      source: `main() {
    var map<string, string> m = {};
    var round = 0;
    while (round < 4) {
        var i = 0;
        while (i < 2000) {
            m[inttostr(i)] = inttostr(i * round) + "v";
            i++;
        }
        var r = 0;
        while (r < 2000) {
            if (r % 3 == round % 3) { m.remove(inttostr(r)); }
            r++;
        }
        round++;
    }
    var total = 0;
    for (k in m) { total += strtoint(k) + len(m[k]); }
    print(m.len());
    print(total);
    return 0;
}
`,
      expected: "1333\n1339086",
      memcheck: true, leaks: true },
    { name: "alloc: a string grown one character at a time, floats pushed and popped",
      source: `main() {
    var string s = "";
    var i = 0;
    while (i < 5000) {
        s = s + inttostr(i % 10);
        i++;
    }
    print(len(s));
    print(s[0..10]);
    print(s[4990..5000]);
    var float[] fs = [];
    var k = 0;
    while (k < 1000) {
        fs.push(k * 0.5);
        k++;
    }
    var float acc = 0.0;
    while (fs.len() > 0) { acc = acc + fs.pop(); }
    print(acc);
    return 0;
}
`,
      expected: "5000\n0123456789\n0123456789\n249750",
      memcheck: true, leaks: true },
    { name: "alloc: linked lists of structs built and walked many times",
      source: `struct Node {
    var val: int;
    var name: string;
    var next: Node = none;
}
main() {
    var total = 0;
    var round = 0;
    while (round < 50) {
        var head = Node { val: 0, name: "n0" };
        var i = 1;
        while (i < 200) {
            head = Node { val: i, name: "n" + inttostr(i), next: head };
            i++;
        }
        var Node cur = head;
        while (true) {
            total += cur.val + len(cur.name);
            if (cur.next == none) { break; }
            cur = cur.next;
        }
        round++;
    }
    print(total);
    return 0;
}
`,
      expected: "1029500",
      memcheck: true, leaks: true },
    { name: "borrow: walking a list built in a loop doesn't free it (B60)",
      source: `struct Node {
    var val: int;
    var next: Node = none;
}
main() {
    var head = Node { val: 0 };
    var i = 1;
    while (i < 5) {
        head = Node { val: i, next: head };
        i++;
    }
    var total = 0;
    var Node cur = head;
    while (true) {
        total += cur.val;
        if (cur.next == none) { break; }
        cur = cur.next;
    }
    print(total);
    return 0;
}
`,
      expected: "10",
      memcheck: true, leaks: true },
    { name: "borrow: a variable assigned in an if, borrowed then reassigned (B60)",
      source: `struct P {
    var n: int;
    var next: P = none;
}
main() {
    var p = P { n: 1, next: P { n: 5 } };
    var x = input();
    if (x > 0) {
        p = P { n: 2, next: P { n: 3 } };
    }
    var P q = p;
    q = q.next;
    print(p.n);
    print(q.n);
    return 0;
}
`,
      stdin: "1\n",
      expected: "2\n3",
      memcheck: true, leaks: true },

    // ── Several errors in one program ────────────────────────────────────
    // (the regexes match all of stderr, so they also check no other errors are reported)

    { name: "errors: separate mistakes are all reported, in order",
      source: main(lines("var int x = \"a\";", "var string s = 5;", "print(nope);")),
      shouldError: true, errorMatch: /^Error: 2:\d+: Type annotation mismatch: declared int, inferred string\nError: 3:\d+: Type annotation mismatch: declared string, inferred int\nError: 4:\d+: Undefined identifier: nope\n$/ },
    { name: "errors: a failed declaration isn't reported again where it's used",
      source: main(lines("var int x = \"a\";", "print(x + 1);", "var y = x * 2;", "print(y);")),
      shouldError: true, errorMatch: /^Error: 2:\d+: Type annotation mismatch[^\n]*\n$/ },
    { name: "errors: a mistake in a loop body is reported once",
      source: main(lines("var i = 0;", "while (i < 3) {", "    print(nope);", "    i++;", "}")),
      shouldError: true, errorMatch: /^Error: 4:\d+: Undefined identifier: nope\n$/ },
    { name: "errors: mistakes in different functions are all reported",
      source: lines("function f(int a): int { return \"x\"; }", "function g(): int { return missing(); }") + "\n" + main(`print(f(1) + g());`),
      shouldError: true, errorMatch: /^Error: 1:[^\n]*\nError: 2:\d+: Undefined function: missing\n$/ },
    { name: "errors: mistakes in a method and in main are both reported",
      source: lines("struct P {", "    var n: int;", "    fn get(): int { return this.nope; }", "}") + "\n" + main(lines("var p = P { n: 1 };", "print(p.get(2));")),
      shouldError: true, errorMatch: /^Error: 3:[^\n]*nope[^\n]*\nError: 7:\d+: [^\n]*expects 0 args, got 1\n$/ },
    { name: "errors: checking carries on after a nested block",
      source: main(lines("var i = 0;", "while (i < 2) {", "    if (i == 1) {", "        var string s = 1;", "    }", "    i++;", "}", "print(undefinedThing);")),
      shouldError: true, errorMatch: /^Error: 5:[^\n]*\nError: 9:\d+: Undefined identifier: undefinedThing\n$/ },
    { name: "errors: argument and ownership mistakes are reported together",
      source: `function add(int a, int b): int { return a + b; }\n` +
              main(lines("print(add(\"q\", 2));", "var int[][] m = new int[2][2];", "var int[] row = new int[2];", "m[0] = row;", "row[0] = 1;")),
      shouldError: true, errorMatch: /^Error: 3:\d+: Argument 1 of add[^\n]*\nError: 7:\d+: row was stored into an array or struct[^\n]*\n$/ },
    { name: "errors: a syntax error still stops at the first",
      source: main(lines("var x = ;", "var int y = \"a\";")),
      shouldError: true, errorMatch: /^Error: [^\n]*\n$/ },

    // ── Compile errors ───────────────────────────────────────────────────

    { name: "error: undefined variable", source: main(`print(nope);`), shouldError: true, errorMatch: /Undefined/ },
    { name: "error: undefined function", source: main(`nope(1);`), shouldError: true, errorMatch: /Undefined function/ },
    { name: "error: wrong argument count",
      source: `function f(int a) { return a; }\n` + main(`print(f(1, 2));`), shouldError: true, errorMatch: /expects 1 args/ },
    { name: "error: string declared as int", source: main(`var int x = "s";`), shouldError: true, errorMatch: /mismatch/ },
    { name: "error: assigning string to int variable", source: main(`var x = 1;\n x = "s";`), shouldError: true, errorMatch: /mismatch/ },
    { name: "error: string + int", source: main(`var s = "a" + 1;`), shouldError: true },
    { name: "error: duplicate declaration in the same scope", source: main(`var a = 1;\n var a = 2;`), shouldError: true, errorMatch: /Duplicate/ },
    { name: "error: break outside a loop", source: main(`break;`), shouldError: true },
    { name: "error: error message has line:col",
      source: `main() {\n    var a = 1;\n    print(zzz);\n    return 0;\n}`, shouldError: true, errorMatch: /3:\d+: Undefined/ },
    { name: "error: missing semicolon on the last statement",
      source: `main() {\n    print(1)\n}`, shouldError: true },
    { name: "error: unclosed block",
      source: `main() {\n    print(1);\n`, shouldError: true },
    { name: "error: tokens left over after an expression (B64)",
      source: main(`var int x = 5 7 banana;\n print(x);`), shouldError: true, errorMatch: /2:15: Unexpected '7'/ },
    { name: "error: a missing semicolon doesn't swallow the next line (B64)",
      source: `main() {\n    var int x = 5\n    print(x);\n    return 0;\n}\n`, shouldError: true, errorMatch: /2:17: Expected ';' after '5'/ },
    { name: "error: missing semicolon before a closing brace (B64)",
      source: `main() {\n    print(1);\n    print(2)\n}\n`, shouldError: true, errorMatch: /3:12: Expected ';' after '\)'/ },
    { name: "error: missing semicolon at the end of the file (B64)",
      source: `var int x = 5`, shouldError: true, errorMatch: /1:13: Expected ';' after '5'/ },
    { name: "error: missing semicolon in a for header (B64)",
      source: main(`for (var int i = 0 i < 3; i++) {\n print(i);\n }`), shouldError: true, errorMatch: /Unexpected 'i'/ },
    { name: "error: a type without var says to use var (B64)",
      source: main(`u8 status = 5;`), shouldError: true, errorMatch: /2:1: A declaration starts with 'var': var u8 status/ },
    { name: "error: a for loop's type without var says to use var (B64)",
      source: main(`for (int i = 0; i < 3; i++) {\n print(i);\n }`), shouldError: true, errorMatch: /A declaration starts with 'var': var int i/ },
    { name: "error: a binary literal with a digit other than 0 or 1 (B65)",
      source: main(`print(0b102);`), shouldError: true, errorMatch: /'2' isn't a binary digit/ },
    { name: "error: .len() on a pointer (B67)",
      source: main(`var ptr<u8> p = ptr<u8>("abc");\n print(p.len());`), shouldError: true, errorMatch: /\.len\(\) needs an array, map or string, not ptr<u8>/ },
    { name: "error: .len() on an int (B67)",
      source: main(`var int x = 5;\n print(x.len());`), shouldError: true, errorMatch: /\.len\(\) needs an array, map or string, not int/ },
    { name: "syntax: a bare return; returns 0 (B71)",
      source: `function f(int n) {\n    if (n > 0) { return; }\n    return 7;\n}\n` + main(`print(f(1));\n print(f(0));`), expected: "0\n7" },
    { name: "error: '=' in an if condition (B71)",
      source: main(`var int x = 5;\n if (x = 0) {\n print(1);\n }`), shouldError: true, errorMatch: /3:\d+: '=' in an if condition assigns a value; to compare, use '=='/ },
    { name: "error: '=' in a while condition (B71)",
      source: main(`var int x = 5;\n while (x = 1) {\n break;\n }`), shouldError: true, errorMatch: /'=' in a while condition assigns a value/ },
    { name: "error: if without brackets (B71)",
      source: main(`var int header = 5;\n if header == 0 {\n print(1);\n }`), shouldError: true, errorMatch: /3:\d+: Expected '\(' after 'if'/ },
    { name: "error: while without brackets (B71)",
      source: main(`var int x = 0;\n while x < 3 {\n x++;\n }`), shouldError: true, errorMatch: /Expected '\(' after 'while'/ },
    { name: "error: unclosed bracket in an if (B71)",
      source: main(`if (1 == 1 {\n print(1);\n }`), shouldError: true, errorMatch: /Expected '\)' to close the '\(' after 'if'/ },
    { name: "error: a misspelled for is pointed out (B71)",
      source: main(`from (var int i = 0; i < 3; i++) {\n print(i);\n }`), shouldError: true, errorMatch: /2:\d+: Expected '\)' before ';' \('from \(\.\.\.; \.\.\.\)' looks like a loop: did you mean 'for'\?\)/ },
    { name: "error: nothing after '=' (B71)",
      source: main(`var int x = ;`), shouldError: true, errorMatch: /2:\d+: Expected a value after '=' for x/ },
    { name: "error: nothing after '=' in an assignment (B71)",
      source: main(`var int x = 1;\n x = ;`), shouldError: true, errorMatch: /3:\d+: Expected a value after '='/ },
    { name: "syntax: a semicolon after a closing brace is an empty statement (B64)",
      source: `function f() {\n    return 1;\n};\nmain() {\n    if (true) {\n        print(f());\n    };\n    while (false) {\n    };\n    ;\n    return 0;\n};\n`, expected: "1" },
    // B73: struct field mistakes and running out of tokens are errors with a position, not crashes
    { name: "error: a field type written [int] (B73)",
      source: `struct Bag {\n    var items: [int];\n}\n` + main(`print(1);`), shouldError: true, errorMatch: /2:\d+: Expected a type after 'items:', got '\['/ },
    { name: "error: a field with no type (B73)",
      source: `struct P {\n    var x;\n}\n` + main(`print(1);`), shouldError: true, errorMatch: /2:\d+: Field x needs a type/ },
    { name: "error: a field missing its ';' (B73)",
      source: `struct P {\n    var x: int\n    var y: int;\n}\n` + main(`print(1);`), shouldError: true, errorMatch: /3:\d+: Expected ';' after field x, got 'var'/ },
    { name: "error: something other than a field or method in a struct (B73)",
      source: `struct P {\n    x: int;\n}\n` + main(`print(1);`), shouldError: true, errorMatch: /2:\d+: Expected a field \(var name: type;\), a method/ },
    { name: "error: a statement at the top level (B73)",
      source: `print(1);\n` + main(`print(2);`), shouldError: true, errorMatch: /1:\d+: Unexpected 'print' at the top level/ },
    { name: "error: the file ends inside a struct (B73)",
      source: `struct P {\n    var x: int;\n`, shouldError: true, errorMatch: /2:\d+: Unexpected end of file/ },

    // B74
    { name: "error: a program with no main (B74)",
      source: `fn helper(): int {\n    return 1;\n}\n`, shouldError: true, errorMatch: /No main\(\) function/ },

    // B75: both declaration orders everywhere
    { name: "struct: fields declared type first (B75)",
      source: `struct Op {\n    var int multiplier;\n    var string label = "op";\n    var int[] xs;\n    const int id = 7;\n}\n` +
              main(`var o = Op { multiplier: 3, xs: [4, 5] };\n print(o.multiplier);\n print(o.label);\n print(o.xs[1]);\n print(o.id);`),
      expected: "3\nop\n5\n7", memcheck: true, leaks: true },
    { name: "vars: locals and globals declared name: type (B75)",
      source: `var g: int = 3;\nconst greeting: string = "hi";\n` +
              main(`var x: int = 5;\n var s: string = "a" + "b";\n var xs: int[] = [1, 2];\n var f: float = 2;\n print(x + g);\n print(s);\n print(xs.len());\n print(f);\n print(greeting);`),
      expected: "8\nab\n2\n2\nhi", memcheck: true, leaks: true },
    { name: "error: a declaration with no '=' (B75)",
      source: main(`var x: int;`), shouldError: true, errorMatch: /2:\d+: Expected '=' and a value after x, got ';'/ },

    // B76: calling a function value held in a field, tuple or array element, or returned by a call
    { name: "fn values: calling a field holding a function (B76)", memcheck: true, leaks: true,
      source: `struct Operation {\n    var callback: fn(int): int;\n    var multiplier: int;\n    fn execute(int value): int {\n        return this.callback(value) * this.multiplier;\n    }\n}\n` +
              `fn double(int x): int {\n    return x * 2;\n}\nfn square(int x): int {\n    return x * x;\n}\n` +
              main(`var op = Operation { callback: double, multiplier: 3 };\n print(op.execute(5));\n op.callback = square;\n print(op.execute(5));\n print(op.callback(4));`),
      expected: "30\n75\n16" },
    { name: "fn values: calling a tuple element and a returned function (B76)", memcheck: true, leaks: true,
      source: `fn dbl(int x): int {\n    return x * 2;\n}\nfn sq(int x): int {\n    return x * x;\n}\n` +
              `fn adder(int k): fn(int): int {\n    fn add(int x): int {\n        return x + k;\n    }\n    return add;\n}\n` +
              main(`var (fn(int): int, int) pair = (sq, 1);\n print(pair.0(4));\n print(dbl(pair.0(3)));\n print(adder(10)(5));\n var a = adder(1);\n print(a(a(1)));`),
      expected: "16\n18\n15\n3" },
    { name: "fn values: an array of function values is freed (B79)", memcheck: true, leaks: true,
      source: `fn dbl(int x): int {\n    return x * 2;\n}\n` + main(`var fs = [dbl, dbl];\n print(fs.len());`), expected: "2" },
    { name: "fn values: calling array elements, typed (fn(int): int)[] (B79)", memcheck: true, leaks: true,
      source: `fn dbl(int x): int {\n    return x * 2;\n}\nfn sq(int x): int {\n    return x * x;\n}\nfn adder(int k): fn(int): int {\n    fn add(int x): int {\n        return x + k;\n    }\n    return add;\n}\n` + main(`var fs = [dbl, sq];\n print(fs[1](6));\n var f = fs[0];\n print(f(4));\n var (fn(int): int)[] gs = [sq];\n print(gs[0](5));`),
      expected: "36\n8\n25" },
    { name: "fn values: closures in an array, overwritten, pushed, popped and removed (B79)", memcheck: true, leaks: true,
      source: `fn dbl(int x): int {\n    return x * 2;\n}\nfn sq(int x): int {\n    return x * x;\n}\nfn adder(int k): fn(int): int {\n    fn add(int x): int {\n        return x + k;\n    }\n    return add;\n}\n` + main(`var fs = [adder(1), adder(2)];\n print(fs[1](10));\n fs[1] = adder(100);\n print(fs[1](10));\n fs[0] = dbl;\n print(fs[0](10));\n fs.push(adder(5));\n fs.push(sq);\n var g = fs.pop();\n print(g(3));\n var h = fs.remove(2);\n print(h(2));\n print(fs.len());`),
      expected: "12\n110\n20\n9\n7\n2" },
    { name: "fn values: for-in over an array of functions, as a parameter, return value and field (B79)", memcheck: true, leaks: true,
      source: `fn dbl(int x): int {\n    return x * 2;\n}\nfn sq(int x): int {\n    return x * x;\n}\nfn adder(int k): fn(int): int {\n    fn add(int x): int {\n        return x + k;\n    }\n    return add;\n}\n` + `fn applyAll((fn(int): int)[] fs, int v): int {\n    var total = 0;\n    for (f in fs) {\n        total += f(v);\n    }\n    return total;\n}\nfn make(): (fn(int): int)[] {\n    return [dbl, adder(1)];\n}\nstruct H {\n    var hs: (fn(int): int)[];\n}\n` +
              main(`print(applyAll(make(), 3));\n var a = make();\n print(applyAll(a, 1));\n var h = H { hs: [dbl, adder(7)] };\n print(h.hs[1](1));\n h.hs.push(sq);\n print(h.hs[2](4));`),
      expected: "10\n4\n8\n16" },
    { name: "fn values: fn(int): int[] is still a function returning int[] (B79)", memcheck: true, leaks: true,
      source: `fn mk(int n): int[] {\n    return [n, n];\n}\n` + main(`var fn(int): int[] f = mk;\n var xs = f(3);\n print(xs[1]);\n var (fn(int): int[]) g = mk;\n print(g(4)[0]);`),
      expected: "3\n4" },
    { name: "error: storing a non-function in an array of functions (B79)",
      source: `fn dbl(int x): int {\n    return x * 2;\n}\nfn sq(int x): int {\n    return x * x;\n}\nfn adder(int k): fn(int): int {\n    fn add(int x): int {\n        return x + k;\n    }\n    return add;\n}\n` + main(`var (fn(int): int)[] fs = [dbl];\n fs.push(5);`), shouldError: true, errorMatch: /Type mismatch/ },
    { name: "fn values: a closure stored in a field and called through it (B76)", memcheck: true, leaks: true,
      source: `struct Box {\n    var label: string;\n    var f: fn(string): string;\n}\n` +
              `fn suffixer(string end): fn(string): string {\n    fn add(string s): string {\n        return s + end;\n    }\n    return add;\n}\n` +
              main(`var b = Box { label: "x", f: suffixer("!") };\n print(b.f(b.label));\n b.f = suffixer("?");\n print(b.f("y"));`),
      expected: "x!\ny?" },
    { name: "fn values: an inherited field and a nested struct's field (B76)", memcheck: true, leaks: true,
      source: `struct Base {\n    var cb: fn(int): int;\n}\nstruct Child extends Base {\n    var n: int;\n}\nstruct Outer {\n    var inner: Child;\n}\n` +
              `fn inc(int x): int {\n    return x + 1;\n}\n` +
              main(`var c = Child { cb: inc, n: 2 };\n print(c.cb(c.n));\n var o = Outer { inner: Child { cb: inc, n: 9 } };\n print(o.inner.cb(o.inner.n));`),
      expected: "3\n10" },
    { name: "fn values: float arguments through a field call (B76)",
      source: `struct S {\n    var f: fn(float): float;\n}\nfn half(float x): float {\n    return x / 2;\n}\n` + main(`var s = S { f: half };\n print(s.f(5));`),
      expected: "2.5" },
    { name: "error: calling something that isn't a function (B76)",
      source: main(`var (int, int) pair = (1, 2);\n print(pair.1(3));`), shouldError: true, errorMatch: /3:\d+: pair\.1 is an int, not a function/ },
    { name: "error: a field call with the wrong number of arguments (B76)",
      source: `struct S {\n    var f: fn(int): int;\n}\nfn id(int x): int {\n    return x;\n}\n` + main(`var s = S { f: id };\n print(s.f(1, 2));`),
      shouldError: true, errorMatch: /s\.f expects 1 args, got 2/ },
    { name: "error: a field call with the wrong argument type (B76)",
      source: `struct S {\n    var f: fn(int): int;\n}\nfn id(int x): int {\n    return x;\n}\n` + main(`var s = S { f: id };\n print(s.f("a"));`),
      shouldError: true },

    // B77
    { name: "print: bools print as true and false (B77)",
      source: `var bool flag = false;\nfn isEven(int n): bool {\n    if (n == 0) {\n        return true;\n    }\n    return isEven(n - 2);\n}\n` +
              main(`print(isEven(10));\n print(isEven(8) == false);\n var b = true;\n print(!b);\n print(flag);\n print(3 < 4);\n var bool[] bs = [true, false];\n print(bs[1]);\n print(5);\n print(int(b));`),
      expected: "true\nfalse\nfalse\nfalse\ntrue\nfalse\n5\n1" },

    // B78
    { name: "ops: ++ and -- on fields and elements (B78)", memcheck: true, leaks: true,
      source: `struct Counter {\n    var count: int;\n    var xs: int[];\n    fn bump() {\n        this.count++;\n        this.xs[0]--;\n    }\n}\nstruct Outer {\n    var c: Counter;\n}\n` +
              main(`var c = Counter { count: 1, xs: [10, 20] };\n c.bump();\n c.count++;\n c.xs[1]++;\n print(c.count);\n print(c.xs[0]);\n print(c.xs[1]);\n var o = Outer { c: Counter { count: 5, xs: [] } };\n o.c.count--;\n print(o.c.count);\n var a = [1, 2];\n a[0]++;\n print(a[0]);`),
      expected: "3\n9\n21\n4\n2" },
    // closures inside containers: replacing, removing, and storing a value back where it came from
    // (the new value must be retained before the old one is released)
    { name: "closures: in a map, overwritten and removed", memcheck: true, leaks: true,
      source: `fn adder(int k): fn(int): int {\n    fn add(int x): int {\n        return x + k;\n    }\n    return add;\n}\n` + main(`var map<string, fn(int): int> m = {};\n m["a"] = adder(1);\n m["b"] = adder(2);\n m["a"] = adder(10);\n print(m["a"](1));\n m.remove("b");\n var f = m["a"];\n print(f(0));`),
      expected: "11\n10" },
    { name: "closures: in fields of structs in an array, overwritten", memcheck: true, leaks: true,
      source: `fn adder(int k): fn(int): int {\n    fn add(int x): int {\n        return x + k;\n    }\n    return add;\n}\n` + `struct S {\n    var f: fn(int): int;\n}\n` + main(`var ss = [S { f: adder(1) }, S { f: adder(2) }];\n ss[0] = S { f: adder(5) };\n print(ss[0].f(1));\n ss[1].f = adder(7);\n print(ss[1].f(1));`),
      expected: "6\n8" },
    { name: "closures: an array element stored back into itself, directly and through a copy", memcheck: true, leaks: true,
      source: `fn adder(int k): fn(int): int {\n    fn add(int x): int {\n        return x + k;\n    }\n    return add;\n}\n` + main(`var cbs = [adder(1), adder(2)];\n cbs[0] = cbs[0];\n print(cbs[0](1));\n var fn(int): int f = cbs[0];\n cbs[0] = f;\n print(cbs[0](1));\n print(f(1));\n cbs[1] = f;\n print(cbs[1](5));`),
      expected: "2\n2\n2\n6" },
    { name: "closures: a field and a map value stored back into themselves", memcheck: true, leaks: true,
      source: `fn adder(int k): fn(int): int {\n    fn add(int x): int {\n        return x + k;\n    }\n    return add;\n}\n` + `struct S {\n    var f: fn(int): int;\n}\n` + main(`var s = S { f: adder(3) };\n s.f = s.f;\n print(s.f(1));\n var g = s.f;\n s.f = g;\n print(g(0));\n var map<string, fn(int): int> m = {};\n m["a"] = adder(4);\n m["a"] = m["a"];\n var h = m["a"];\n m["a"] = h;\n print(m["a"](1));\n var k = adder(6);\n k = k;\n print(k(1));`),
      expected: "4\n3\n5\n7" },
    { name: "borrow: a three-step borrow chain across loop iterations is caught",
      source: `struct B {\n    var xs: int[];\n}\n` + main(`var B a = B { xs: [1] };\n var int[] c = [0];\n var int[] b = [0];\n for (var int i = 0; i < 3; i++) {\n print(c[0]);\n c = b;\n b = a.xs;\n a.xs = [i + 5];\n }`),
      shouldError: true, errorMatch: /c refers to b's value, which may have been freed when b was reassigned[\s\S]*b refers to a's value, which may have been freed when a had part of it replaced/ },
];

runSuite("Language tests", tests);
