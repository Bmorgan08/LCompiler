# TODO

Every tracked bug (B19-B79, S1-S3) is fixed; their diagnoses and fixes are in
`Test/known-bugs.js`. A new bug gets an id there and tests marked with it in
`Test/LanguageTests.js` / `Test/StdlibTests.js`; they are expected to fail until it is
fixed, and `node Test/LanguageTests.js --bugs` runs just those tests.

`--memcheck --leaks` on every test finds no invalid frees, use-after-frees or leaks.

The next stage is making what L already does dependable, not adding features.

## 1. First-hour fixes

Done (B73-B79): struct field mistakes and a file ending early are positioned errors, not
crashes; a missing `main` is a compile error; declarations take `var int x` and
`var x: int` everywhere; function values in fields, tuple elements and call results can be
called directly (`this.callback(x)`, `pair.0(x)`, `make(1)(2)`); `print` shows bools as
`true` / `false`; `++` / `--` work on fields and elements; arrays of functions are
written `(fn(int): int)[]` and freed properly.

Open:
- A field call where one struct has a function field `f` and another has a method `f` is
  still read as a method call: copy the field to a variable first.

## 2. Diagnostics

Treat error messages as part of the language. Every error should have a file, line and
column, and say what was expected, e.g.

```
Error: Expected ':' after field name
 --> main.l:4:9
```

A linker error or a compiler crash should never reach the user.

## 3. Evidence

### Memory
Reference counting can't free cycles, e.g. a closure stored in a variable it captures
(the env holds the closure, the closure holds the env). Wanted:
- Tests that build cycles on purpose and record that they leak (so a change is noticed).
- Leak checks after many repeated calls.
- Tests mixing closures, nested containers and struct references.
- A section in LANGUAGE.md on what the ownership model does and doesn't free.

### Performance
Small L vs C benchmarks, same algorithm, several runs each:
1. Numbers: loops, arithmetic, function calls.
2. Data: arrays, structs, iteration.
3. Functions: indirect calls and closures.

Compare compile time, run time and executable size. The goal is to know where L stands,
not to prove it matches C.
