#!/usr/bin/env python3
"""roombi's relay: lets your phone reach the roombi on your computer from anywhere.

Your computer visits every few seconds to pick up messages and leave news. Everything
it carries is locked with a key made from your password on your own devices, so this
program can't read it. It knows your account's name, when your computer last visited,
and how big the messages are.

Runs anywhere Python 3.8+ runs, with nothing to install:

    python3 server/roombi_relay.py --port 8080         # try it on your computer

On PythonAnywhere, add these lines at the END of your WSGI file:

    import sys
    sys.path.insert(0, '/home/YOURNAME/roombi/server')
    from roombi_relay import mount
    application = mount(application, '/roombi')

Settings (environment variables, all optional):
    ROOMBI_DATA       where to keep its small database   (default ~/roombi-data)
    ROOMBI_SIGNUPS    "open" or "closed" (nobody new)     (default open)
    ROOMBI_MAX        how many accounts it will take      (default 100)
"""
import gzip
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(os.path.dirname(HERE), 'web')
NAME_RE = re.compile(r'^[a-z0-9][a-z0-9._-]{1,23}$')
HEX32 = re.compile(r'^[0-9a-f]{32}$')
HEX64 = re.compile(r'^[0-9a-f]{64}$')
ID_RE = re.compile(r'^[0-9a-f]{12,40}$')
B64_RE = re.compile(r'^[A-Za-z0-9+/]+=*$')
TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
         '.woff': 'font/woff', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8'}
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; "
       "connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
TOKEN_DAYS = 60
QUIET_DAYS = 180     # accounts whose computer hasn't visited in this long are tidied away
MAX_BODY = 300000
MAX_STATE = 260000
MAX_MESSAGE = 24000

SCHEMA = """
create table if not exists accounts(name text primary key, salt text, chk text, hub text, state text, sid integer default 0, seen real default 0, watched real default 0, made real);
create table if not exists tokens(token text primary key, name text, pid text, device text, since real, seen real);
create table if not exists asks(id text primary key, name text, m text, at real);
create table if not exists replies(id text primary key, name text, m text, at real);
create table if not exists nonces(nonce text primary key, name text, until real);
create table if not exists fails(who text, at real);
create table if not exists conf(k text primary key, v text);
create index if not exists asks_name on asks(name);
create index if not exists fails_who on fails(who);
"""


class Err(Exception):
    def __init__(self, status, msg):
        super().__init__(msg)
        self.status, self.msg = status, msg


def sha(b):
    return hashlib.sha256(b).hexdigest()


class Relay:
    def __init__(self, data=None, signups=None, most=None):
        self.data = data or os.environ.get('ROOMBI_DATA') or os.path.join(os.path.expanduser('~'), 'roombi-data')
        self.signups = signups or os.environ.get('ROOMBI_SIGNUPS', 'open')
        self.most = int(most or os.environ.get('ROOMBI_MAX', 100))
        os.makedirs(self.data, mode=0o700, exist_ok=True)
        self.file = os.path.join(self.data, 'relay.db')
        with self.db() as d:
            d.executescript(SCHEMA)
        self.swept = 0
        self.cache = {}

    def db(self):
        d = sqlite3.connect(self.file, timeout=10)
        d.row_factory = sqlite3.Row
        return d

    # ── small helpers ──
    def secret(self, d):
        r = d.execute('select v from conf where k=?', ('secret',)).fetchone()
        if r:
            return r['v']
        d.execute('insert or ignore into conf values(?,?)', ('secret', secrets.token_hex(24)))
        return d.execute('select v from conf where k=?', ('secret',)).fetchone()['v']

    def slow(self, d, who, limit=8):
        n = d.execute('select count(*) c from fails where who=? and at>?', (who, time.time() - 600)).fetchone()['c']
        if n >= limit:
            raise Err(429, 'Too many tries. Wait 10 minutes.')

    def sweep(self, d):
        now = time.time()
        if now - self.swept < 600:
            return
        self.swept = now
        d.execute('delete from asks where at<?', (now - 300,))
        d.execute('delete from replies where at<?', (now - 300,))
        d.execute('delete from nonces where until<?', (now,))
        d.execute('delete from fails where at<?', (now - 600,))
        d.execute('delete from tokens where seen<?', (now - TOKEN_DAYS * 86400,))
        for r in d.execute('select name from accounts where max(seen, made)<?', (now - QUIET_DAYS * 86400,)).fetchall():
            self.wipe(d, r['name'])

    @staticmethod
    def wipe(d, name):
        for t in ('accounts', 'tokens', 'asks', 'replies'):
            d.execute('delete from %s where name=?' % t, (name,))

    @staticmethod
    def text(m, k, rx, what='That'):
        v = m.get(k)
        if not isinstance(v, str) or not rx.match(v):
            raise Err(400, "%s didn't come through right." % what)
        return v

    @staticmethod
    def box(v, most):
        if not isinstance(v, str) or len(v) > most or not B64_RE.match(v):
            raise Err(400, "That message didn't come through right.")
        return v

    # ── your computer ──
    def hub(self, d, m):
        name = self.text(m, 'name', NAME_RE, 'The name')
        r = d.execute('select * from accounts where name=?', (name,)).fetchone()
        if not r or not hmac.compare_digest(r['hub'], sha(self.text(m, 'key', HEX64, 'The key').encode())):
            raise Err(401, "This relay doesn't know this computer. Turn \"Control from anywhere\" off and on again.")
        return name, r

    def join(self, d, m, ip):
        name = self.text(m, 'name', NAME_RE, 'The name')
        salt, chk, key = self.text(m, 'salt', HEX32), self.text(m, 'check', HEX64), sha(self.text(m, 'key', HEX64).encode())
        r = d.execute('select * from accounts where name=?', (name,)).fetchone()
        if r:
            if not hmac.compare_digest(r['hub'], key):
                raise Err(409, 'Someone else already uses the name "%s" here. Pick a different account name.' % name)
            if r['chk'] != chk:
                d.execute('delete from tokens where name=?', (name,))   # new password: everyone signs in again
            d.execute('update accounts set salt=?, chk=?, state=null where name=?', (salt, chk, name))
            return {'ok': True}
        if self.signups != 'open':
            raise Err(403, "This relay isn't taking new accounts.")
        if d.execute('select count(*) c from accounts').fetchone()['c'] >= self.most:
            raise Err(403, 'This relay is full.')
        self.slow(d, 'join ' + ip, 10)
        d.execute('insert into fails values(?,?)', ('join ' + ip, time.time()))
        d.execute('insert into accounts(name, salt, chk, hub, made) values(?,?,?,?,?)', (name, salt, chk, key, time.time()))
        return {'ok': True}

    def leave(self, d, m, ip):
        self.wipe(d, self.hub(d, m)[0])
        return {'ok': True}

    def visit(self, d, m, ip):
        name, r = self.hub(d, m)
        now = time.time()
        if m.get('state'):
            d.execute('update accounts set state=?, sid=sid+1 where name=?', (self.box(m['state'], MAX_STATE), name))
        for x in (m.get('replies') or [])[:30]:
            d.execute('insert or replace into replies values(?,?,?,?)', (self.text(x, 'id', ID_RE), name, self.box(x.get('m'), MAX_STATE), now))
        for x in (m.get('forget') or [])[:30]:
            d.execute('delete from tokens where name=? and pid=?', (name, str(x)))
        d.execute('update accounts set seen=? where name=?', (now, name))
        asks = [{'id': a['id'], 'm': a['m']} for a in d.execute('select * from asks where name=? order by at', (name,)).fetchall()]
        d.execute('delete from asks where name=?', (name,))
        phones = [{'id': t['pid'], 'name': t['device'], 'seen': int(t['seen'] * 1000)} for t in d.execute('select * from tokens where name=? order by seen desc limit 20', (name,)).fetchall()]
        return {'asks': asks, 'watching': now - r['watched'] < 25, 'phones': phones}

    # ── your phone ──
    def challenge(self, d, m, ip):
        self.slow(d, 'in ' + ip)
        name = str(m.get('name') or '').strip().lower()[:40]
        r = d.execute('select salt from accounts where name=?', (name,)).fetchone()
        nonce = secrets.token_hex(32)
        d.execute('insert into nonces values(?,?,?)', (nonce, name, time.time() + 120))
        return {'nonce': nonce, 'salt': r['salt'] if r else sha((self.secret(d) + name).encode())[:32]}

    def signin(self, d, m, ip):
        nonce, proof = self.text(m, 'nonce', HEX64), self.text(m, 'proof', HEX64)
        n = d.execute('select * from nonces where nonce=?', (nonce,)).fetchone()
        name = n['name'] if n else ''
        self.slow(d, 'in ' + ip)
        self.slow(d, 'as ' + name, 20)
        d.execute('delete from nonces where nonce=?', (nonce,))
        r = d.execute('select * from accounts where name=?', (name,)).fetchone()
        ok = False
        if n and r and n['until'] > time.time():
            mask = hmac.new(bytes.fromhex(r['chk']), bytes.fromhex(nonce), hashlib.sha256).digest()
            auth = bytes(a ^ b for a, b in zip(bytes.fromhex(proof), mask))
            ok = hmac.compare_digest(sha(auth), r['chk'])
        if not ok:
            d.executemany('insert into fails values(?,?)', [('in ' + ip, time.time()), ('as ' + name, time.time())])
            d.commit()      # remember the wrong try even though this ends in an error
            raise Err(401, "That name and password don't match, or \"Control from anywhere\" is off on your computer.")
        token = secrets.token_hex(32)
        device = re.sub(r"[^\w .,'()-]", '', str(m.get('device') or ''))[:40] or 'A phone'
        d.execute('insert into tokens values(?,?,?,?,?,?)', (sha(token.encode()), name, secrets.token_hex(6), device, time.time(), time.time()))
        return {'token': token, 'name': name}

    def phone(self, d, m):
        t = d.execute('select * from tokens where token=?', (sha(self.text(m, 'token', HEX64).encode()),)).fetchone()
        if not t or t['seen'] < time.time() - TOKEN_DAYS * 86400:
            raise Err(401, 'Sign in again.')
        return t

    def look(self, d, m, ip):
        t = self.phone(d, m)
        now = time.time()
        r = d.execute('select * from accounts where name=?', (t['name'],)).fetchone()
        d.execute('update accounts set watched=? where name=?', (now, t['name']))
        d.execute('update tokens set seen=? where token=?', (now, t['token']))
        out = {'sid': r['sid'], 'ago': round(now - r['seen'], 1) if r['seen'] else None, 'replies': []}
        if m.get('since') != r['sid'] and r['state']:
            out['state'] = r['state']
        for i in (m.get('waiting') or [])[:20]:
            x = d.execute('select * from replies where id=? and name=?', (str(i), t['name'])).fetchone()
            if x:
                out['replies'].append({'id': x['id'], 'm': x['m']})
                d.execute('delete from replies where id=?', (x['id'],))
        return out

    def ask(self, d, m, ip):
        t = self.phone(d, m)
        if d.execute('select count(*) c from asks where name=?', (t['name'],)).fetchone()['c'] >= 25:
            raise Err(429, 'Your computer hasn\'t picked up the last messages yet. Is it on?')
        i = self.text(m, 'id', ID_RE)
        d.execute('insert or ignore into asks values(?,?,?,?)', (i, t['name'], self.box(m.get('m'), MAX_MESSAGE), time.time()))
        d.execute('update accounts set watched=? where name=?', (time.time(), t['name']))
        return {'ok': True}

    def signout(self, d, m, ip):
        d.execute('delete from tokens where token=?', (sha(self.text(m, 'token', HEX64).encode()),))
        return {'ok': True}

    ROUTES = {'hub/join': join, 'hub/leave': leave, 'hub/visit': visit, 'challenge': challenge, 'signin': signin, 'look': look, 'ask': ask, 'signout': signout}

    # ── the web part ──
    def page(self, path, environ):
        rel = 'index.html' if path in ('', '/') else path.lstrip('/')
        f = os.path.normpath(os.path.join(WEB, rel))
        ext = os.path.splitext(f)[1]
        if not f.startswith(WEB + os.sep) or ext not in TYPES or not os.path.isfile(f):
            raise Err(404, 'Not here.')
        st = os.stat(f)
        tag = '"%x-%x"' % (st.st_size, int(st.st_mtime))
        head = [('Content-Type', TYPES[ext]), ('ETag', tag), ('Cache-Control', 'no-cache'), ('X-Content-Type-Options', 'nosniff'),
                ('Referrer-Policy', 'no-referrer'), ('Content-Security-Policy', CSP), ('Vary', 'Accept-Encoding')]
        if environ.get('HTTP_IF_NONE_MATCH') == tag:
            return '304 Not Modified', head, b''
        got = self.cache.get(f)
        if not got or got[0] != tag:
            with open(f, 'rb') as fh:
                raw = fh.read()
            got = self.cache[f] = (tag, raw, None if ext in ('.woff', '.png') else gzip.compress(raw))
        if got[2] and 'gzip' in environ.get('HTTP_ACCEPT_ENCODING', ''):
            return '200 OK', head + [('Content-Encoding', 'gzip')], got[2]
        return '200 OK', head, got[1]

    def __call__(self, environ, start_response):
        path, method = environ.get('PATH_INFO') or '/', environ.get('REQUEST_METHOD', 'GET')
        try:
            if path == '/' and not (environ.get('REQUEST_URI') or '/').split('?')[0].endswith('/') and environ.get('SCRIPT_NAME'):
                start_response('302 Found', [('Location', environ['SCRIPT_NAME'] + '/')])
                return [b'']
            if not path.startswith('/api/'):
                if method not in ('GET', 'HEAD'):
                    raise Err(404, 'Not here.')
                status, head, body = self.page(path, environ)
            else:
                status, out = '200 OK', None
                what = path[5:]
                if method == 'GET' and what == 'hello':
                    out = {'mode': 'away', 'state': 'signin'}
                elif method == 'POST' and what in self.ROUTES:
                    if not (environ.get('CONTENT_TYPE') or '').startswith('application/json'):
                        raise Err(415, 'Not here.')
                    n = int(environ.get('CONTENT_LENGTH') or 0)
                    if n > MAX_BODY:
                        raise Err(413, 'Too big.')
                    try:
                        m = json.loads(environ['wsgi.input'].read(n).decode('utf-8') or '{}')
                        assert isinstance(m, dict)
                    except Exception:
                        raise Err(400, "That wasn't readable.")
                    ip = environ.get('HTTP_X_REAL_IP') or environ.get('REMOTE_ADDR') or '?'
                    d = self.db()
                    try:
                        with d:
                            self.sweep(d)
                            out = self.ROUTES[what](self, d, m, ip)
                    finally:
                        d.close()
                else:
                    raise Err(404, 'Not here.')
                body = json.dumps(out).encode()
                head = [('Content-Type', 'application/json'), ('Cache-Control', 'no-store'), ('X-Content-Type-Options', 'nosniff')]
        except Err as e:
            names = {400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 413: 'Too Large', 415: 'Unsupported', 429: 'Too Many'}
            status, body = '%d %s' % (e.status, names.get(e.status, 'Error')), json.dumps({'error': e.msg}).encode()
            head = [('Content-Type', 'application/json'), ('Cache-Control', 'no-store')]
        head.append(('Content-Length', str(len(body))))
        start_response(status, head)
        return [b'' if method == 'HEAD' else body]


_relay = None


def application(environ, start_response):
    global _relay
    if _relay is None:
        _relay = Relay()
    return _relay(environ, start_response)


def mount(app, prefix='/roombi'):
    """Your website, with roombi's relay living at `prefix`. Everything else goes to your site as before."""
    def both(environ, start_response):
        path = environ.get('PATH_INFO') or '/'
        if path == prefix or path.startswith(prefix + '/'):
            env = dict(environ, SCRIPT_NAME=environ.get('SCRIPT_NAME', '') + prefix, PATH_INFO=path[len(prefix):] or '/')
            env.setdefault('REQUEST_URI', path)
            return application(env, start_response)
        return app(environ, start_response)
    return both


def main(argv):
    import argparse
    from socketserver import ThreadingMixIn
    from wsgiref.simple_server import WSGIRequestHandler, WSGIServer, make_server
    ap = argparse.ArgumentParser(description="roombi's relay")
    ap.add_argument('--port', type=int, default=8080)
    ap.add_argument('--host', default='127.0.0.1')
    ap.add_argument('--data')
    a = ap.parse_args(argv)
    if a.data:
        os.environ['ROOMBI_DATA'] = a.data

    class Threaded(ThreadingMixIn, WSGIServer):
        daemon_threads = True

    class Quiet(WSGIRequestHandler):
        def log_message(self, *args):
            pass
    server = make_server(a.host, a.port, application, server_class=Threaded, handler_class=Quiet)
    print('roombi relay at http://%s:%d' % (a.host, a.port), flush=True)
    server.serve_forever()


if __name__ == '__main__':
    main(sys.argv[1:])
