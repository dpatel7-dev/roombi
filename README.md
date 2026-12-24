# roombi

**Your Roomba, from your computer and your phone.** Set it up, start it, build cleaning programs, set
timetables, and watch what it's doing on a live 3D model. roombi talks straight to the robot over your
home Wi-Fi.

![The Roomba cleaning a living room, with a sentence you can change: Clean everywhere, until it's done, then go home](docs/img/home.jpg)

## Get it

**Windows.** Press the Windows key, type `cmd`, press Enter. Paste this line and press Enter:

```
curl.exe -fsSL https://raw.githubusercontent.com/dpatel7-dev/roombi/main/install.ps1 | powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::In.ReadToEnd() | iex"
```

**Linux** (and Mac). Open a terminal, paste this line, press Enter:

```
curl -fsSL https://raw.githubusercontent.com/dpatel7-dev/roombi/main/install.sh | sh
```

roombi opens by itself and walks you through the rest. No administrator password needed.
**Stuck? [The setup guide](docs/SETUP.md) explains every single step.**

No Roomba nearby? Pick *Try roombi with a pretend one* and play with everything.

## Will it work with mine?

| | |
| --- | --- |
| **Yes** | Wi-Fi Roombas that use the app called **iRobot Home (Classic)**: 600 series (like the 675 and 690), 800, 900, e, i, j and s series |
| **No** | Roombas that use the newer app called **Roomba Home** (2025 and later). Careful: the new **Roomba Plus 675**, which mops, is one of these. The classic 675 is round and black with a big CLEAN button |
| **No** | Roombas without Wi-Fi |

What you see depends on what your model can do. A 675 has no map, so it can't tell anyone where it is: the
path in the picture is a guess, and it can't see your room. So you draw the room once, in about two minutes.
To clean another room, you carry it in and shut the door. Models with a map show where they really are, draw the
floor by themselves, and can clean rooms by name.

## What it does

- **Rooms.** Draw your room: how big, where the dock and the sofa are, what's dirty, what to stay away from. The 3D
  picture becomes your room. Then clean all of it, or just the dirty spots. roombi works out how long it needs.
- **Clean.** Fill in a sentence: *Clean everywhere for 30 minutes, then go home. If it gets stuck, beep until I help it.*
- **Programs.** Put steps in a row: clean, go home, charge, wait for me, beep, do it again. Choose what
  happens if it gets stuck, the battery runs out, or the bin fills up (on models that can tell).
- **Timetable.** A simple one saved inside the robot (works with the computer off), and one that runs your programs.
- **The 3D model.** Look at it close up, with the whole room, from above, underneath or inside. When something jams, it turns
  over, lights up that part, and tells you how to fix it. Click any part to see what it's for.
- **Care.** Reminds you to clean the filter, brushes and wheels, and shows you how.
- **History.** Every clean, how long it took, and whether it needed help.
- **Your phone.** Scan a code and you're in. [Away from home too](docs/ANYWHERE.md), if you want.

![Drawing a room from above: a sofa, a rug, the dock, a yellow dirty spot and a red place to keep out of](docs/img/draw.jpg)

![The robot turned over with its jammed brushes lit up red, and five steps to fix them](docs/img/stuck.jpg)

## From the keyboard

| Type | To |
| --- | --- |
| `roombi` | open the app |
| `roombi clean` / `pause` / `stop` / `home` / `beep` | do that |
| `roombi clean kitchen` | clean a room you drew |
| `roombi run quick tidy` | run a program |
| `roombi status` | see what it's doing |
| `roombi phone` | let phones in, and show the code to scan |
| `roombi account` | make your account, or set a new password |
| `roombi on` / `off` | start with your computer, or don't |
| `roombi icon` | put the icon back in the Start menu |
| `roombi doctor` | find out what's wrong |
| `roombi update` / `uninstall` | newest version / remove it |

On a computer that's always on (a Raspberry Pi is perfect), timetables never miss and your phone can always
get in. No screen on it? Install, then type `roombi phone`.

## Private by design

- Your account and your robot's password stay on your computer, in `~/.roombi`.
- Only this computer can open roombi until you turn on *Use my phone*. Then devices on your home Wi-Fi can, once signed in.
- Your password is never sent or saved, not even at home: your device proves it knows it.
- *Control from anywhere* is off until you turn it on. The website in the middle only carries locked messages it can't read.

At home, pages travel over plain `http://`, like most things on a home network. Someone already on your Wi-Fi
with the right tools could see what roombi shows, but not your password.

## How it works

Plain Node.js (18 or newer), nothing to install with it. If you don't have Node.js, the installer keeps a
private copy in roombi's own folder. The robot speaks MQTT over TLS on port 8883; what's known about that comes from
[dorita980](https://github.com/koalazak/dorita980), [Roomba980-Python](https://github.com/NickWaterton/Roomba980-Python)
and [Roomba-Wifi-Initial-Provisioning](https://github.com/kumy/Roomba-Wifi-Initial-Provisioning). The 3D uses
[three.js](https://threejs.org) (MIT) and the letters are M PLUS Rounded 1c (OFL).

| | |
| --- | --- |
| `src/` | the part that runs in the background: robot, programs, accounts, server |
| `web/` | the app you see |
| `server/roombi_relay.py` | the optional website part for control from anywhere |
| `test/` | tests, with a fake Roomba that speaks the real language: `npm test` |

roombi is not made by iRobot or connected to it. Roomba is iRobot's trademark. MIT licence.
