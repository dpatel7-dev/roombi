# Setting up roombi, one step at a time

You need: your Roomba, its dock, your home Wi-Fi, and a computer **in the same home** as the Roomba.
It takes about 5 minutes. You only do it once.

> **Check first:** is your Roomba the kind that uses the **iRobot Home (Classic)** app? The 675 is: round,
> black, with a big CLEAN button and two small buttons next to it. The new *Roomba Plus 675* that mops is a
> different robot and won't work with roombi.

## 1. Install roombi

### On Windows

1. Press the **Windows key** on your keyboard.
2. Type `cmd` and press **Enter**. A black window opens. That's supposed to happen.
3. Copy this whole line:

   ```
   curl.exe -fsSL https://raw.githubusercontent.com/dpatel7-dev/roombi/main/install.ps1 | powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::In.ReadToEnd() | iex"
   ```
4. Click in the black window, press **Ctrl + V**, then **Enter**.
5. Wait until it says **Done**. roombi opens by itself. You can close the black window.

### On Linux

1. Open **Terminal** (on many computers: Ctrl + Alt + T).
2. Copy this whole line:

   ```
   curl -fsSL https://raw.githubusercontent.com/dpatel7-dev/roombi/main/install.sh | sh
   ```
3. In the terminal, press **Ctrl + Shift + V**, then **Enter**.
4. Wait until it says **Done**. roombi opens by itself.

From now on, roombi is with your other apps. Windows also gets an icon on the desktop.

## 2. Make your account

Pick a name and a password. You'll use the same ones on your phone. **Write the password down.** There's no
"forgot password" email, because nobody else has your account. (You can always set a new one on this computer.)

## 3. Is the Roomba on your Wi-Fi?

Look at the small Wi-Fi light on top of the robot (three curved lines).

- **On and steady:** press **Yes**.
- **Off or blinking, or you're not sure:** press **No**. roombi shows you how to put it on your Wi-Fi with
  iRobot's phone app. You need that app only once.

If you have two Wi-Fi names, use the one **without** 5G in it. The 675 can't hear 5 GHz Wi-Fi.

## 4. Three quick checks

- The Roomba is on its dock and has a light on.
- iRobot's app is closed on **every** phone in the house. A Roomba only talks to one app at a time.
- Your computer is on the same Wi-Fi (not a guest network, and no VPN).

Using Home Assistant with it? Turn that part off first, for the same reason.

Press **Find my Roomba**. If Windows asks about the firewall, tick **Private networks** and press **Allow**.

![roombi found a Roomba 675](img/found.jpg)

Press your Roomba's name.

## 5. Hold two buttons

This is how the robot knows you're really standing next to it.

1. Leave it on its dock.
2. Press the **house** button and the **target** button at the same time. They're the two small ones next to
   the big CLEAN button. (Yours might say DOCK and SPOT.)
3. Hold them for about **2 seconds**. When it plays a tune, let go. The Wi-Fi light blinks.

![The 3D robot shows which two buttons to hold](img/hold.jpg)

You don't have to press anything on the computer. The page moves on when it works.

**It didn't play a tune?** You let go too early. Try again.
**It restarted?** You held for 10 seconds or more. Wait a minute, then try again.

## 6. Give it a name

Then press **Clean** and watch it go. Or show roombi your room first (step 7).

## 7. Draw your room (2 minutes)

A 675 can't see. It has no camera and no map: it drives, bumps into things and turns. So you show roombi your room
once, and the living room in the picture becomes yours.

1. Press **Rooms**. Pick the one that's most like yours.
2. **Size.** Move the two sliders. No tape measure? Walk along the wall heel to toe: one shoe is about one foot
   (30 cm). Is a corner missing? Pick that shape.
3. **Dock and doors.** In the picture, drag the dock and the green arrows to where they really are.
4. **Furniture.** Tap a thing to add it, then drag it to its place. Push a sofa against a wall and it turns the right
   way round by itself. The round handle makes things bigger or smaller.
5. **What to clean.** Mark dirty spots (yellow), and places it should keep out of (red).
6. Press **Done**.

![Drawing a room from above](img/draw.jpg)

*Red stripes* are floor it can't get to: it needs a gap of about 14 inches (35 cm).

Now press **Start** next to your room. roombi tells you what to do first, like shutting the door, and works out how long
the room needs. To clean only the dirty spots, change the words in the sentence.

**The robot can't see your red marks.** Put a box or a chair there. roombi reminds you every time.

**Another room?** Press **Draw another room**. If the dock isn't in it, roombi tells you when to carry the robot in.

## 8. Your phone (if you want)

1. In roombi, open **Settings** and press **Let my phone in**.
2. Point your phone's camera at the square code. Tap the link that pops up.
3. Tap your browser's share or menu button, then **Add to Home Screen**. Now it's like an app.

Your phone has to be on your home Wi-Fi. Want it to work everywhere? See [Control from anywhere](ANYWHERE.md).

<img src="img/phone.jpg" alt="roombi on a phone, at night" width="260">

---

## When something doesn't work

**It can't find my Roomba.** roombi tells you the most likely reason and what to do. The usual ones:

- *Your Roomba isn't on this Wi-Fi.* Its Wi-Fi light is off or blinking, or it's on a different Wi-Fi than this computer.
- *I can't see anything else on this Wi-Fi.* You're on a guest network, which keeps devices apart. Use the normal one.
- *This computer isn't in your house*, or *This is Linux inside Windows.* roombi has to be on a real computer at home.
- Windows' firewall said no. Press the Windows key, type *Allow an app through Windows Firewall*, open it, press
  *Change settings*, and tick **Node.js** under Private.

Under **What I checked** there's a line you can copy and send to someone who's helping you.

**There's no icon in the Start menu.** Press the Windows key and type `roombi`: new apps don't always show at the top.
Not there? Press the Windows key, type `cmd`, press Enter, then type `roombi icon` and press Enter. (Did you install it
in an Ubuntu or Linux window? That one can't use the Start menu. Do step 1 again, in **Command Prompt**.)

**"Another app is talking to it."** Close iRobot's app on every phone (swipe it away), and turn off the Roomba
in Home Assistant. Wait half a minute.

**It worked yesterday, now it says "Not connected".** Is the dock plugged in? Is the Wi-Fi on? Give it two
minutes: roombi keeps looking, even if the robot got a new address. Still nothing? Take the robot off its dock,
hold the two small buttons for 10 seconds to restart it, and put it back.

**My Roomba is an i, j or s model and holding the button doesn't work.** Some of those keep their password with
iRobot. On the *Hold* page, press **Sign in to iRobot instead**. That goes straight to iRobot once and isn't saved.

**The robot in the picture is somewhere else than the real one.** A 675 can't tell anyone where it is, so the picture
guesses. What it's doing, the battery, the time and any trouble are real.

**Spot cleaning doesn't start.** iRobot never made spot an official Wi-Fi command. roombi tries it, and if your robot
ignores it, asks you to press the target button instead.

**I forgot my password.** On the computer, open roombi from your apps. It lets you in. Then Settings,
**Change password**.

**Anything else.** Open a terminal, type `roombi doctor` and press Enter. It checks everything and tells you the fix.
