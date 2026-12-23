# Casement

Turn websites into Linux desktop apps, and manage all of them from one console.

![The console, listing five website apps with their status, memory, processor use and storage](docs/apps.png)

Casement does the same job as [nativefier](https://github.com/nativefier/nativefier), which was archived in 2023. It is a new program, not a fork, because of one design difference:

| | nativefier | Casement |
|---|---|---|
| Browser engine | A full copy on disk and in memory for every app | One copy, on disk and in memory, shared by all apps |
| Keeping it current | Rebuild each app by hand. Version 52 always rebuilds on Electron 25 (2023). | The shared engine updates itself |
| Disk use per app | About 235 MB, plus login data | A few KB, plus login data |

## Install

```sh
git clone https://github.com/Dhia-dbh/casement.git
cd casement
./install.sh
```

It needs `curl`, `tar`, `unzip` and `sha256sum`, but not Node.js or root. It downloads Electron, puts everything in `~/.local/share/casement`, and adds Casement to your applications menu. Run it again after changing the code to upgrade. Your apps and logins stay.

## What it does

- **Apps.** Enter an address. Casement finds the name and icon, and creates the app and its applications menu entry. Each app has its own window, dock icon, unread badge, notifications and login.
- **Console.** For every app: whether it runs, memory, processor use, disk use, engine version, dates, folder, launcher, permissions and settings. The memory of the shared engine is listed separately. Most changes apply to a running app at once.
- **Updates.** Once a day, Casement looks for a new Electron release, verifies it, starts it in a hidden window as a test, and only then switches to it. Open apps move over when you press Restart in the console, or the next time Casement starts. You can go back to the previous engine for a week, after which it is deleted to free about 280 MB.
- **Sleep.** An app can be set to free its page's memory after 5 minutes minimised or hidden. It loads again when you return. This is off by default and does not suit chat apps, because no messages arrive while it sleeps.
- **Logins that stay.** Each app keeps its own profile. Cookies that a site would drop when the app closes are kept for 90 days. You can turn this off per app.
- **Passwords.** Import a CSV from your browser or password manager. When you click a sign-in field, the app offers the logins saved for that site, and one click fills them in.
- **nativefier import.** The console lists your nativefier apps. Import copies the login, takes over the launcher, and leaves the old app untouched until you move it to the Trash.

## Screenshots

**Permissions, settings and storage of one app**

![The page of one app, with permissions, settings, status and storage](docs/app.png)

**Passwords imported from a CSV**

![The passwords page, with three demo logins and hidden passwords](docs/passwords.png)

**The shared browser engine**

![The browser engine page, with version, update settings and license notice](docs/engine.png)

## Commands

```
casement                    open the console
casement add <address>      open the console to add a website
casement run <id>           open an app
casement list               list apps and whether they run
casement update             update the browser engine now
casement uninstall          remove Casement but keep apps' login data
casement uninstall --purge  remove Casement and all login data and passwords
```

## How passwords are protected

- They are stored in `vault.json`, encrypted with a key from your system keyring (GNOME Keyring or KWallet). Without a keyring, Casement refuses to store them.
- A page is offered only the logins of its own site, over HTTPS. Sites are told apart with the Public Suffix List, so `alice.github.io` never sees logins of `bob.github.io`. A few sites that share accounts, such as Messenger and Facebook, are listed in `src/lib/domains.js`.
- The page receives a login only after you click it.
- As in any browser on Linux, another program running under your account can ask the keyring for the key.

## Memory

Private memory with three sites open at once (WhatsApp Web, Messenger and Monkeytype, signed out), measured on a virtual display on 23 December 2026:

| | Engine, run 1 | Engine, run 2 | Engine and pages, run 1 |
|---|---|---|---|
| nativefier 52 | 342 MB | 337 MB | 773 MB |
| An earlier Casement, one engine process per app | 396 MB | 404 MB | 860 MB |
| Casement 1.0, one engine process for all apps | 176 MB | 175 MB | 654 MB |

Run 2 has no comparable total, because WhatsApp had not finished loading in two of the three. Most of what remains is the sites' own pages (478 MB in run 1), which no program around them can shrink. Signed-in sites use more.

## Limits of this version

- All apps share one engine process. If that process crashes, every app closes. If one page crashes, only that app is affected.
- Cookies are stored unencrypted in each app's folder, as in nativefier. Use disk encryption if others have access to your computer.
- Sign-in forms inside a frame from another site are not offered logins. Right-click the field and use Fill Saved Login where the form is in the page itself but was not recognised.
- Casement does not offer to save passwords you type.
- No Widevine, so Netflix, Spotify and similar sites do not play protected media.
- Google sometimes refuses sign-in from browsers other than its own.
- Ubuntu 23.10 and later restrict the sandbox that Chromium needs. If apps do not start there, add an AppArmor profile for `~/.local/share/casement/runtimes/*/electron`. Do not disable the sandbox.

## Code

```
install.sh, bin/casement   installer and launcher
src/main.js                entry point: starts the host, or the engine self-test
src/host.js                the one process behind the console and all apps
src/cli.js                 commands, and the background update
src/console/               the console window
src/wrapper/               one website: windows, links, permissions, login
src/lib/                   shared logic, no Electron needed
```

There are no npm dependencies and no build step.

```sh
npm test                                # unit tests, about a second
test/e2e/run.sh console                 # real engine on a virtual display
test/e2e/run.sh app
test/e2e/run.sh shared                  # several apps in one process
test/e2e/run.sh sites                   # real websites
LEGACY_BUILD=~/Applications/nativefier/Name-linux-x64 test/e2e/run.sh legacy
```

The end-to-end tests need `xvfb`, `xdotool`, `x11-utils`, `gnome-keyring`, `python3-gi` and an installed Casement, whose engine they borrow. They use a temporary home folder.

## License

Copyright (C) 2026 [Dhia Ben Hamouda](https://github.com/Dhia-dbh)

Casement is free software under the [GNU Affero General Public License, version 3 only](LICENSE), with [additional terms](ADDITIONAL-TERMS.md) that protect the author's credit. It comes with no warranty. In short:

- You may download, use, fork, change and share it.
- You must keep the credit "Based on Casement by Dhia Ben Hamouda, https://github.com/Dhia-dbh/casement" in the source and in the program's interface.
- If you share a modified version, or let others use one over a network, you must offer its source under this same license and mark it as changed.
- You may not present it as your own original work.

The license texts are what counts, not this summary. Casement contains no nativefier code. See [NOTICE](NOTICE) for the parts made by others.
