# Control from anywhere

At home you don't need this: your phone talks to your computer over your own Wi-Fi.

To start the Roomba from school or the shops, your phone and your computer need a place to leave each other
messages. That's the **relay**: one small Python file on a website of yours. Every message is locked with your
password before it leaves, so the website can't read it.

You need: a free [PythonAnywhere](https://www.pythonanywhere.com) website. These steps add roombi to the one you
have. Nothing already there changes. (On djp7.pythonanywhere.com, `YOURNAME` is `djp7`.)

## Put the relay on your website (once)

1. Sign in to PythonAnywhere. Open the **Consoles** tab and start a **Bash** console.
2. Paste this and press Enter:

   ```
   cd ~ && git clone https://github.com/dpatel7-dev/roombi.git
   ```
3. Open the **Web** tab. Under **Code**, click the link next to **WSGI configuration file**.
4. Go to the very **end** of that file and add these four lines. Change `YOURNAME` to your PythonAnywhere name:

   ```python
   import sys
   sys.path.insert(0, '/home/YOURNAME/roombi/server')
   from roombi_relay import mount
   application = mount(application, '/roombi')
   ```
5. Click **Save**, go back to the **Web** tab, and click the green **Reload** button.
6. Check it: open `https://YOURNAME.pythonanywhere.com/roombi`. You should see a sign-in page.

## Turn it on (once)

1. On your computer, open roombi. Go to **Settings**, then **Control from anywhere**.
2. Check the address says `https://YOURNAME.pythonanywhere.com/roombi`.
3. Press **Turn it on**. It should say **It works**.

## Use it

On your phone, open `https://YOURNAME.pythonanywhere.com/roombi` and sign in with your roombi name and password.

- Your computer has to be on and awake. If it isn't, the page says so.
- The first tap after a while can take up to 15 seconds: your computer only looks for messages now and then
  when nobody's watching. After that it's about 2 seconds.

## Good to know

- To update the relay later: in a Bash console, `cd ~/roombi && git pull`, then press Reload.
- To stop strangers making accounts on your relay, add `import os; os.environ['ROOMBI_SIGNUPS'] = 'closed'` above
  those four lines after you've turned yours on.
- To take it away: delete the four lines, press Reload, and delete the `roombi` and `roombi-data` folders.
