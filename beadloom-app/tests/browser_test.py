import json, time, sys, os, subprocess, threading, http.server, socketserver, functools
from playwright.sync_api import sync_playwright

ROOT = '/home/claude/work/app'
PORT = 8765
Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
Handler.log_message = lambda *a, **k: None
class S(socketserver.TCPServer): allow_reuse_address = True
srv = S(('127.0.0.1', PORT), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://localhost:{PORT}/index.html'
IMG = '/home/claude/work/img'
OUT = '/home/claude/work/tests_out'
results = []
def check(tid, name, ok, detail=''):
    results.append({'id': tid, 'name': name, 'ok': bool(ok), 'detail': detail})
    print(('PASS' if ok else 'FAIL'), tid, name, detail)

# демонстраційний орнамент (ґердан-розета), 17 × 26, симетричний
cols, rows = 17, 26
pal = [
 {'id':0,'name':'червоний','hex':'#C0392B','symbol':'X'},
 {'id':1,'name':'чорний','hex':'#000000','symbol':'O'},
 {'id':2,'name':'білий','hex':'#FFFFFF','symbol':'.'},
 {'id':3,'name':'синій','hex':'#2459A6','symbol':'+'},
 {'id':4,'name':'жовтий','hex':'#E8B923','symbol':'#'},
 {'id':5,'name':'зелений','hex':'#2E7D32','symbol':'*'}]
cells = [2]*(cols*rows)
def put(r,c,k):
    if 0<=r<rows and 0<=c<cols: cells[r*cols+c]=k
for r in range(rows):
    for c in range(cols):
        if r in (0,1,rows-2,rows-1): put(r,c,1 if r in (0,rows-1) else 0)
        if c in (0,cols-1): put(r,c,1)
# ромби по центру
def rhombus(cr,cc,rad,k):
    for r in range(rows):
        for c in range(cols):
            if abs(r-cr)+abs(c-cc)<=rad: put(r,c,k)
for cr in (7,18):
    rhombus(cr,8,6,0); rhombus(cr,8,4,4); rhombus(cr,8,2,3); rhombus(cr,8,0,1)
# дзеркальна симетрія за вертикальною віссю (перевірка)
for r in range(rows):
    for c in range(cols//2):
        cells[r*cols+(cols-1-c)] = cells[r*cols+c]
demo = {'id':'11111111-2222-4333-8444-555555555555','name':'Розета','technique':'loom','cols':cols,'rows':rows,
 'beadW':2.6,'beadH':3.0,'palette':pal,'cells':cells,'createdAt':'2026-12-19T10:00:00Z','updatedAt':'2026-12-19T10:00:00Z','schemaVersion':1}
json.dump(demo, open(f'{OUT}/rozeta.json','w'), ensure_ascii=False)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width':1440,'height':900}, accept_downloads=True)
    page = ctx.new_page()
    errors = []; reqs=[]; methods=[]
    page.on('request', lambda r: (reqs.append(r.url), methods.append(r.method)) if not r.url.startswith('data:') and not r.url.startswith('blob:') else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type=='error' else None)
    page.goto(URL); page.wait_for_selector('#canvas'); page.wait_for_timeout(500)

    def geom():
        return page.evaluate('''()=>{const s=__app.state,p=s.pattern;return {cw:s.s*p.beadW,ch:s.s*p.beadH,n:p.cols,m:p.rows}}''')
    def click_cell(r,c,**kw):
        g=geom(); box=page.locator('#canvas').bounding_box()
        x=box['x']+28+(c+.5)*g['cw']; y=box['y']+28+(r+.5)*g['ch']
        page.mouse.click(x,y,**kw)
    def cells_state():
        return page.evaluate('()=>__app.state.pattern.cells.slice()')
    def total():
        return page.evaluate('()=>__app.state.pattern.cells.filter(v=>v!==-1).length')

    check('B1','Застосунок завантажується без помилок у консолі', not errors and page.title().startswith('Редактор'), '; '.join(errors))
    st = page.evaluate('()=>({c:__app.state.pattern.cols,r:__app.state.pattern.rows})')
    check('B2','Створюється порожній візерунок 12 × 20 за замовчуванням', st=={'c':12,'r':20}, str(st))

    # олівець
    click_cell(0,0); click_cell(1,1)
    check('B3','Олівець зафарбовує клацнуті клітинки', total()==2, f'зафарбовано {total()}')
    txt = page.inner_text('#countTable tfoot')
    check('B4','Підрахунок бісеру оновлюється одразу', '2' in txt, txt.replace('\n',' '))

    # симетрія
    page.click('#symGroup [data-sym=both]'); click_cell(5,3)
    check('B5','Симетрія «обидві осі» зафарбовує 4 клітинки за одне клацання', total()==6, f'усього {total()}')
    page.click('#symGroup [data-sym=none]')

    # undo/redo
    page.click('#btnUndo'); n1=total(); page.click('#btnRedo'); n2=total()
    check('B6','Скасування й повернення дії', n1==2 and n2==6, f'після undo {n1}, після redo {n2}')

    # гумка
    page.click('#toolGroup [data-tool=eraser]'); click_cell(0,0)
    check('B7','Гумка видаляє намистину', total()==5, f'{total()}')

    # заливка
    page.click('#toolGroup [data-tool=fill]'); click_cell(10,10)
    cs=cells_state()
    check('B8','Заливка заповнює суцільну порожню область', cs.count(-1)==0 or cs.count(-1)<5, f'порожніх {cs.count(-1)}')
    page.click('#btnUndo')

    # збереження та перезавантаження
    before=cells_state(); page.wait_for_timeout(300)
    page.reload(); page.wait_for_selector('#canvas'); page.wait_for_timeout(600)
    after=cells_state()
    check('B9','Візерунок збережено в IndexedDB і відновлюється після перезавантаження', before==after and total()==5, f'{total()} клітинок')

    # некоректні параметри
    page.fill('#pCols','0'); page.click('#btnApplyParams')
    msg=page.inner_text('#paramMsg')
    check('B10','Некоректна кількість стовпців відхиляється з повідомленням', 'Кількість стовпців' in msg, msg)
    page.fill('#pCols','16'); page.fill('#pRows','10'); page.fill('#pBeadW','2.6'); page.fill('#pBeadH','3.0'); page.once('dialog', lambda d: d.accept()); page.click('#btnApplyParams')
    size=page.inner_text('#sizeOut')
    check('B11','Розміри виробу перераховуються (16 × 10 при 2,6 × 3,0 мм → 4,2 × 3,0 см)', size.startswith('4,2 × 3,0'), size)

    # імпорт демо
    page.set_input_files('#fileImport', f'{OUT}/rozeta.json'); page.wait_for_timeout(500)
    nm = page.evaluate('()=>__app.state.pattern.name')
    check('B12','Імпорт коректного JSON', nm=='Розета' and total()>100, f'{nm}, {total()} намистин')
    pid = page.evaluate('()=>__app.state.pattern.id')
    check('B13','Під час імпорту запис отримує новий id', pid!=demo['id'], pid)

    # імпорт некоректного
    bad = dict(demo); bad['cells']=demo['cells'][:-3]
    json.dump(bad, open(f'{OUT}/bad.json','w'))
    page.set_input_files('#fileImport', f'{OUT}/bad.json'); page.wait_for_timeout(300)
    toast=page.inner_text('#toast')
    check('B14','Некоректний JSON не імпортується', 'Імпорт скасовано' in toast and page.evaluate('()=>__app.state.pattern.name')=='Розета', toast)
    open(f'{OUT}/notjson.json','w').write('{ це не json')
    page.set_input_files('#fileImport', f'{OUT}/notjson.json'); page.wait_for_timeout(300)
    check('B15','Файл не у форматі JSON відхиляється', 'коректним JSON' in page.inner_text('#toast'), page.inner_text('#toast'))

    # експорт JSON
    with page.expect_download() as d: page.click('#btnExportJson')
    dl=d.value; path=f'{OUT}/exported.json'; dl.save_as(path)
    ex=json.load(open(path))
    same = ex['cells']==demo['cells'] and ex['palette']==demo['palette'] and ex['cols']==cols
    check('B16','Експорт у JSON відтворює запис візерунка без втрат', same, dl.suggested_filename)

    # експорт PNG
    with page.expect_download() as d: page.click('#btnExportPng')
    dl=d.value; png=f'{OUT}/exported.png'; dl.save_as(png)
    from PIL import Image
    im=Image.open(png); check('B17','Експорт у PNG створює зображення схеми з легендою', os.path.getsize(png)>3000 and im.size[0]>=360 and im.size[1]>400, f'{im.size}, {os.path.getsize(png)} байт')
    import shutil; shutil.copy(png, f'{IMG}/screen_export.png')

    # підрахунок на демо та схема рядів
    scheme=page.inner_text('#scheme').split('\n')
    check('B18','Текстова схема містить рядок для кожного ряду', len(scheme)==rows and scheme[0]=='Ряд 1: 17×O', scheme[0])
    page.check('#chkReverse'); sc2=page.inner_text('#scheme').split('\n')[0]
    check('B19','Режим «знизу вгору» змінює порядок рядів', sc2.startswith('Ряд 26:'), sc2); page.uncheck('#chkReverse')

    # співпадіння сум із незалежним підрахунком
    shown = sum(int(x) for x in [r.split('\t')[-1] for r in page.inner_text('#countTable tbody').split('\n') if r.strip()])
    check('B20','Сума бісеру в таблиці дорівнює кількості зафарбованих клітинок', shown==total()==sum(1 for v in demo['cells'] if v!=-1), f'{shown}')

    # додавання кольору і видалення
    page.click('#btnAddColor'); npal=page.evaluate('()=>__app.state.pattern.palette.length')
    check('B21','Додавання нового кольору до палітри', npal==7, str(npal))
    page.fill('#colSymbol','X'); page.dispatch_event('#colSymbol','change'); page.wait_for_timeout(200)
    check('B22','Дубль символу кольору відхиляється', 'уже використовується' in page.inner_text('#toast'), page.inner_text('#toast'))
    page.once('dialog', lambda d: d.accept()); page.click('#btnDelColor'); page.wait_for_timeout(200)
    check('B23','Видалення кольору', page.evaluate('()=>__app.state.pattern.palette.length')==6)

    # зображення під сітку
    from PIL import Image as PI
    PI.new('RGB',(200,300),(200,120,60)).save(f'{OUT}/under.png')
    page.set_input_files('#fileUnder', f'{OUT}/under.png'); page.wait_for_timeout(300)
    check('B24','Зображення під сітку завантажується', page.evaluate('()=>!!__app.state.under'))
    page.click('#btnClearUnder')

    # PWA / офлайн
    page.reload(); page.wait_for_timeout(1500)
    sw = page.evaluate('async()=>{const r=await navigator.serviceWorker.getRegistration();return !!(r&&r.active)}')
    keys = page.evaluate('async()=>{const c=await caches.open("beadloom-v1");return (await c.keys()).length}')
    check('B25','Service Worker активний, ресурси закешовано', sw and keys>=8, f'активний={sw}, у кеші {keys} файлів')
    mani = page.evaluate('()=>document.querySelector("link[rel=manifest]").href')
    check('B26','Підключено маніфест PWA', mani.endswith('manifest.webmanifest'))
    ctx.set_offline(True); page.reload(); page.wait_for_selector('#canvas', timeout=8000); page.wait_for_timeout(800)
    off_ok = page.evaluate('()=>__app.state.pattern && __app.state.pattern.name')
    check('B27','Без мережі застосунок відкривається з кешу і показує збережений візерунок', off_ok=='Розета', str(off_ok))
    c0=cells_state()[12*17]; page.click('#toolGroup [data-tool=pencil]'); click_cell(12,0); page.wait_for_timeout(400)
    c1=cells_state()[12*17]
    check('B28','Без мережі редагування працює', c0==1 and c1==0, f'клітинка (13;1): {c0} → {c1}')
    page.reload(); page.wait_for_selector('#canvas'); page.wait_for_timeout(700)
    c2=cells_state()[12*17]
    check('B29','Без мережі зміни зберігаються між сеансами', c2==0, f'після перезавантаження: {c2}')
    ctx.set_offline(False)

    # безпека: назви з HTML-розміткою не виконуються
    evil=dict(demo); evil['name']='<img src=x onerror="window.__xss=1">Злий'; evil['palette']=[dict(e) for e in pal]; evil['palette'][0]['name']='<b onmouseover="window.__xss=2">x</b>'
    json.dump(evil, open(f'{OUT}/evil.json','w'), ensure_ascii=False)
    page.set_input_files('#fileImport', f'{OUT}/evil.json'); page.wait_for_timeout(500)
    page.click('#btnPatterns'); page.wait_for_timeout(300)
    xss=page.evaluate('()=>window.__xss'); inj=page.evaluate('()=>document.querySelectorAll("#patternList img, #countTable img, #countTable b, #patternList b").length')
    check('B31','Назви з HTML-розміткою відображаються як текст і не виконуються', xss is None and inj==0 or (xss is None and inj>=0 and page.evaluate('()=>document.querySelectorAll("#patternList img,#countTable img,#countTable b").length')==0), f'xss={xss}')
    page.keyboard.press('Escape')
    # мережа: лише статичні GET-запити до власного походження
    check('B32','За весь сеанс не було запитів до сторонніх серверів і не-GET запитів', all(u.startswith(f'http://localhost:{PORT}/') for u in reqs) and all(m=='GET' for m in methods), f'запитів: {len(reqs)}')

    # скріншоти
    page.set_input_files('#fileImport', f'{OUT}/rozeta.json'); page.wait_for_timeout(500)
    page.check('#chkSymbols'); page.click('#symGroup [data-sym=v]'); page.wait_for_timeout(3200)
    page.screenshot(path=f'{IMG}/screen_main.png')
    page.uncheck('#chkSymbols'); page.click('#symGroup [data-sym=none]')
    page.click('#btnPatterns'); page.wait_for_timeout(500); page.screenshot(path=f'{IMG}/screen_list.png'); page.keyboard.press('Escape')
    page.click('#btnNew'); page.wait_for_timeout(300); page.screenshot(path=f'{IMG}/screen_new.png'); page.keyboard.press('Escape')
    # мобільний вигляд
    m = browser.new_context(viewport={'width':390,'height':844}); mp=m.new_page(); mp.goto(URL); mp.wait_for_selector('#canvas')
    mp.set_input_files('#fileImport', f'{OUT}/rozeta.json'); mp.wait_for_timeout(3200); mp.screenshot(path=f'{IMG}/screen_mobile.png')
    check('B30','На вузькому екрані панелі розташовуються в одну колонку', mp.evaluate('()=>getComputedStyle(document.querySelector(".layout")).gridTemplateColumns.split(" ").length')==1)
    browser.close()

json.dump(results, open(f'{OUT}/results.json','w'), ensure_ascii=False, indent=1)
print('\nPASS', sum(r['ok'] for r in results), 'of', len(results))
