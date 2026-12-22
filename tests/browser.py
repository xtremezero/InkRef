"""Run with a local server at localhost:8011, Playwright and Chromium."""
from playwright.sync_api import sync_playwright
import shutil
with sync_playwright() as api:
    browser=api.chromium.launch()
    page=browser.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(3500)
    errors=[]
    page.on("pageerror",lambda e:(errors.append(str(e)),print('ERROR',e)))
    page.on("console",lambda e:print(e.text) if e.type=='error' else None)
    page.goto("http://localhost:8011")
    page.wait_for_selector('.doc-tab')
    key=page.keyboard.press
    def run(name):
        key('F3')
        page.fill('.studio-dialog input[type=search]',name)
        key('Enter')
        page.wait_for_timeout(90)
    def count(n):
        page.wait_for_function("n=>document.querySelectorAll('[data-entity=item]').length===n",arg=n)
    def pos():
        return page.locator('[data-entity=item]').first.evaluate('e=>e.style.transform')
    def saved():
        page.wait_for_function("()=>document.querySelector('#saveState').textContent==='Saved locally'")
    def stage_bounds():
        return page.locator('#stage').bounding_box()
    before=stage_bounds()
    key('n')
    editor=page.locator('.text-label-editor')
    editor.fill('Outside click test')
    page.mouse.click(before['x']+85,before['y']+85)
    assert not editor.is_visible()
    assert page.locator('.text-label-view').inner_text()=='Outside click test'
    key('Control+a')
    assert stage_bounds()==before
    key('Escape')
    assert stage_bounds()==before
    key('Control+a');key('Delete');count(0)
    page.evaluate("""async()=>{
        const canvas=document.createElement('canvas');
        canvas.width=300;canvas.height=150;
        const g=canvas.getContext('2d');g.fillStyle='#65baba';g.fillRect(40,0,260,150);
        const data=new DataTransfer();
        for(const name of ['Blue','Ocean']){
          data.items.add(new File([await new Promise(r=>canvas.toBlob(r))],name+'.png',{type:'image/png'}));
        }
        const input=document.querySelector('#embedInput');input.files=data.files;input.dispatchEvent(new Event('change'));
    }""")
    count(2);saved()
    assert page.locator('.image-reference').first.evaluate('el=>getComputedStyle(el).backgroundColor')=='rgba(0, 0, 0, 0)'
    assert stage_bounds()==before
    key('Control+a');start=pos()
    run('Move selection');key('x');key('2');key('0');key('Enter')
    assert pos()!=start,(pos(),start)
    key('Control+z');page.wait_for_timeout(180);assert pos()==start
    key('Control+Shift+z');page.wait_for_timeout(180);assert pos()!=start
    print('Move and history passed')
    key('F9');page.click('.studio-dialog .accept')
    key('Control+a');key('Control+c');key('Control+v');count(4)
    key('Control+x');count(2)
    page.click('#pasteBtn');count(4)
    key('Control+d');count(6)
    key('Control+z');count(4)
    key('Control+z');count(2)
    key('Control+a');key('Shift+d');count(4)
    key('Control+z');count(2)
    key('Control+a');key('Alt+c');page.click('.studio-dialog .accept')
    run('Image adjustments');page.click('.studio-dialog .accept')
    key('Control+g');page.wait_for_selector('.group-outline')
    key('Control+z');page.wait_for_timeout(150)
    assert not page.locator('.group-outline').count()
    print('Arrange, duplicate, crop, adjustments, grouping passed')
    key('p');page.mouse.move(240,320);page.mouse.down();page.mouse.move(340,390,steps=12);page.mouse.up()
    page.wait_for_selector('[data-stroke-id]')
    key('v');key('Control+a');key('Delete');count(0)
    key('Control+z');count(2);page.wait_for_selector('[data-stroke-id]')
    print('Mixed undo passed')
    saved()
    page.click('#addBoardBtn');count(0)
    page.locator('.doc-tab.active .doc-tab-close').click();count(2)
    page.click('#boardsBtn');page.locator('.studio-choices button').filter(has_text='Closed').click();page.wait_for_timeout(200)
    assert page.locator('.doc-tab').count()==2
    page.once('dialog',lambda d:d.accept());key('Alt+Shift+r');page.wait_for_timeout(350);count(0)
    run('Restore recovery checkpoint');page.locator('.studio-choices button').first.click();page.wait_for_timeout(300)
    assert page.locator('.doc-tab').count()==2
    page.reload();page.wait_for_selector('.doc-tab')
    print('Boards and recovery passed')
    assert not errors,errors
    browser.close()
