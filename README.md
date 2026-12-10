# Window VM

![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![Rust](https://img.shields.io/badge/Rust-000000?style=for-the-badge&logo=rust&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)

Standalone BotGuard VM runner in Node.js (`node:vm`) and compiled Windows binary.

## Legal Disclaimer / Cảnh báo pháp lý

> [!WARNING]
> **For educational and security research purposes only.**
> Using this software to automate, interact with, or circumvent Google reCAPTCHA or any anti-bot protection may violate the **Google Terms of Service** and applicable laws. The authors and contributors are not responsible for any misuse or damages resulting from the use of this repository.

## Structure

- `engine/window/vm_runner.js` — Node.js `node:vm` runner
- `engine/window/probe_surface.js` — Environment surface probes
- `engine/window/timing.js` — Clock & timing utilities
- `engine/window/profiles/` — Browser profile definitions
- `engine/window/answers/` — Fingerprint answers
- `engine/window/assets/vm/` — VM scripts and bytecode assets
- `engine/window-vm.exe` — Standalone Windows executable

## Usage

```bash
node engine/window/vm_runner.js
```

## License

This project is licensed under the [MIT License](LICENSE).
