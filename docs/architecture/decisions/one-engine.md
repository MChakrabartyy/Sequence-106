# One engine everywhere

**Context.** A person may check a file on the website, then ask the API about the same file. Two answers that differ would make both worthless.

**Choice.** Write the rules once in C++, compile them to WebAssembly, and run that one file in the [website](../website.md) and in the [vault](../vault.md). `shared/engine.wasm` is in the repository, so nobody needs a C++ compiler to run the project.

**Turned down.**
- Writing the rules in TypeScript. It is simpler to build, but whole-number arithmetic at 64 bits is slow there, and a recording has many thousands of messages.
- Checking only on the server. Every file would then have to be uploaded.

**Cost.** Changing the [engine](../engine.md) means rebuilding and committing a binary. The tests for the C++ and for the compiled file are separate.
