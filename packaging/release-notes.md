Turn websites into desktop apps that share one browser engine, which keeps itself up to date.

| Your computer | File |
|---|---|
| Windows 10 or 11, Intel or AMD | `windows-x64.exe` |
| Windows 11 on ARM | `windows-arm64.exe` |
| Mac with Apple chip | `mac-arm64.dmg` |
| Mac with Intel chip | `mac-x64.dmg` |
| Linux, Intel or AMD | `linux-x64.run` |
| Linux on ARM | `linux-arm64.run` |

There are no 32-bit files, because Casement's browser engine (Electron) is only made for 64-bit systems.

**First start.** These files are not signed with a paid certificate, so your system asks before running them.

- **Windows:** choose *More info*, then *Run anyway*.
- **Mac:** open *Install Casement* once, then allow it in *System Settings > Privacy & Security > Open Anyway*.
- **Linux:** run `sh Casement-*.run` in a terminal. On Ubuntu 23.10 and later, follow the extra step it prints.

You can compare your download with `SHA256SUMS.txt`.
