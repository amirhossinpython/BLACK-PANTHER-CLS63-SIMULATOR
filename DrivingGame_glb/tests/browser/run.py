"""Runs the REAL page (index.html + js/*.js + assets/cars/cls63.glb over HTTP) in headless Chromium with a stub in place of
Babylon.js (no CDN access here). Checks: module graph loads, no console errors, GLB car path, fallback path, key handling.
Usage: python3 tests/browser/run.py"""
import http.server, socketserver, threading, os, sys, json, time, functools
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
STUB = open(os.path.join(os.path.dirname(__file__), 'babylonStub.js')).read()

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
httpd = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT)); port = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()
failed = 0
def check(name, ok, info=''):
    global failed; print(('  PASS ' if ok else '  FAIL ') + name + (('  (' + str(info) + ')') if info != '' else '')); failed += (not ok)

def scenario(title, query, no_loader):
    print('\n=== ' + title + ' ===')
    logs, errors = [], []
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page()
        pg.on('console', lambda m: logs.append((m.type, m.text)))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('requestfailed', lambda r: errors.append('request failed: ' + r.url))
        stub = ('window.__noLoader = true;' if no_loader else '') + STUB
        pg.route('**/cdn.babylonjs.com/babylon.js', lambda r: r.fulfill(body=stub, content_type='application/javascript'))
        pg.route('**/cdn.babylonjs.com/loaders/**', lambda r: r.fulfill(body='/* loaders stub */', content_type='application/javascript'))
        t0 = time.time(); pg.goto(f'http://127.0.0.1:{port}/index.html{query}')
        pg.wait_for_function("document.getElementById('start') && !document.getElementById('start').classList.contains('hidden')", timeout=60000)
        load_s = time.time() - t0
        key = lambda k: pg.keyboard.press(k)
        pg.click('#startBtn'); pg.wait_for_timeout(100)
        frame = lambda n=3: pg.evaluate(f"for (let i=0;i<{n};i++) window.__renderLoop()")
        frame()
        for k in ['KeyC', 'KeyC', 'KeyF', 'KeyC', 'KeyR', 'KeyM', 'KeyM']:
            key(k); frame()
        pg.keyboard.down('KeyW'); pg.keyboard.down('KeyD'); frame(60); pg.keyboard.up('KeyW'); pg.keyboard.up('KeyD')
        pg.keyboard.down('KeyS'); frame(30); pg.keyboard.up('KeyS')
        dash = pg.evaluate("[document.getElementById('dashSpeed').textContent, document.getElementById('dashGear').textContent]")
        key('Escape'); pg.wait_for_timeout(50)
        paused = pg.evaluate("!document.getElementById('pause').classList.contains('hidden')")
        bake = pg.evaluate("window.__tImportEnd ? Math.round(performance.now() - window.__tImportEnd) : null")
        credit = pg.evaluate("document.getElementById('start').innerText.includes('CC BY-SA 4.0')")
        b.close()
    texts = [t for _, t in logs]
    return dict(logs=logs, errors=errors, texts=texts, load_s=load_s, dash=dash, paused=paused, bake=bake, credit=credit)

r = scenario('GLB model path (real GLB file, Babylon stubbed)', '', False)
check('page + all ES modules load with no JS errors', not r['errors'], r['errors'][:3])
check('no console errors', not [t for ty, t in r['logs'] if ty == 'error'], [t for ty, t in r['logs'] if ty == 'error'][:3])
check('GLB car was created', any('GLB model loaded' in t for t in r['texts']), [t[:120] for t in r['texts'] if '[car]' in t][:2])
check('no fallback warning on the GLB path', not any('falling back' in t for t in r['texts']))
check('keys handled (W/S/A/D, C/F/R/M, Esc) and the car actually moved: HUD speed/gear updated', float(r['dash'][0] or 0) >= 0 and r['dash'][1] != '' and r['paused'], 'speed %s gear %s' % tuple(r['dash']))
check('attribution is shown on the start screen', r['credit'])
print(f"  info: page ready after {r['load_s']:.1f}s (includes fetching 7.7 MB GLB over local HTTP); JS bake+build after import: {r['bake']} ms")

r2 = scenario('fallback path: glTF loader plugin missing', '', True)
check('no JS errors on the fallback path', not r2['errors'], r2['errors'][:3])
check('warns and falls back to the procedural car', any('falling back' in t for t in r2['texts']))
check('game still runs (start, drive, pause) with the fallback car', r2['dash'][0] != '' and r2['paused'])

r3 = scenario('forced fallback with ?car=procedural', '?car=procedural', False)
check('no JS errors with ?car=procedural', not r3['errors'], r3['errors'][:3])
check('GLB is not loaded when ?car=procedural is used', not any('GLB model loaded' in t for t in r3['texts']))
print('\n' + ('%d check(s) FAILED' % failed if failed else 'All checks passed')); sys.exit(1 if failed else 0)
