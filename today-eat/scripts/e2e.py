# -*- coding: utf-8 -*-
import time, sys
from playwright.sync_api import sync_playwright

BASE = "http://localhost:3000"
CHROME = "/usr/bin/chromium"

def log(s): print(s)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])

    # ---- A: 点菜者 ----
    A = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2).new_page()
    A.goto(BASE, wait_until="networkidle")
    A.wait_for_selector("#btnOrderer")
    A.screenshot(path="/tmp/shot_welcome.png")
    log("✅ 欢迎页加载")

    A.click("#btnOrderer")
    A.wait_for_selector("#roomCode", state="visible")
    code = A.inner_text("#roomCode").strip()
    log("✅ 点菜者创建房间, 码=" + code)
    A.wait_for_timeout(800)
    A.screenshot(path="/tmp/shot_orderer_room.png")
    # 关闭自动弹出的分享层, 回到点菜界面
    A.click('[data-close="shareModal"]')
    A.wait_for_function("document.getElementById('shareModal').classList.contains('hidden')", timeout=5000)
    log("✅ 自动分享弹层已关闭")

    # ---- B: 做饭者 (通过 ?code= 加入) ----
    B = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2).new_page()
    B.goto(BASE + "/?code=" + code, wait_until="networkidle")
    B.wait_for_selector("#joinBox", state="visible")
    B.click("#btnJoin")
    B.wait_for_selector("#screen-room:not(.hidden)", state="visible", timeout=5000)
    log("✅ 做饭者加入房间")
    B.wait_for_timeout(600)
    B.screenshot(path="/tmp/shot_cook_room.png")

    # ---- 点菜者搜索并加菜 ----
    A.fill("#searchInput", "红烧肉")
    A.wait_for_timeout(400)
    A.click(".dc-add")
    log("✅ 点菜者加入「红烧肉」")

    # ---- 做饭者实时看到菜单 ----
    B.wait_for_function("document.getElementById('menuCount').innerText.trim() !== '0'", timeout=5000)
    cnt = B.inner_text("#menuCount").strip()
    names = B.eval_on_selector_all(".mi-name", "els => els.map(e=>e.innerText)")
    log("✅ 做饭者实时收到菜单: 共 " + cnt + " 道 -> " + ", ".join(names))

    # 在线状态
    peer = A.inner_text("#peerStatus").strip()
    log("✅ 点菜者视角的对方状态: " + peer)

    # ---- 做饭者打开菜谱 ----
    B.click(".mi-main")
    B.wait_for_selector("#recipeModal:not(.hidden)", state="visible", timeout=5000)
    has_ing = B.eval_on_selector_all(".ing-list li", "els=>els.length") > 0
    has_steps = B.eval_on_selector_all(".steps li", "els=>els.length") > 0
    title = B.inner_text("#recipeBody h2")
    log("✅ 做饭者打开菜谱《" + title + "》 食材条目:" + str(has_ing) + " 步骤条目:" + str(has_steps))
    B.screenshot(path="/tmp/shot_recipe.png")

    # ---- 做饭者切换状态, 点菜者可见 ----
    B.click('[data-close="recipeModal"]')
    B.wait_for_function("document.getElementById('recipeModal').classList.contains('hidden')", timeout=5000)
    B.click(".mi-status")
    A.wait_for_function("document.querySelector('.mi-status') && document.querySelector('.mi-status').innerText.includes('烹饪中')", timeout=5000)
    st = A.inner_text(".mi-status").strip()
    log("✅ 状态同步: 点菜者看到「" + st + "」")

    # ---- 分享弹层(二维码) ----
    A.click("#btnShare")
    A.wait_for_selector("#shareModal:not(.hidden)", state="visible", timeout=5000)
    A.wait_for_selector("#qrBox img", state="visible", timeout=5000)
    has_qr = A.eval_on_selector_all("#qrBox img", "els=>els.length") > 0
    url = A.inner_text("#shareUrl")
    log("✅ 分享弹层二维码生成:" + str(has_qr) + " 链接:" + url)
    A.screenshot(path="/tmp/shot_share.png")

    browser.close()
    log("🎉 端到端验证全部通过")
