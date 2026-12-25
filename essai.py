import subprocess, re, time, os
os.makedirs("vues", exist_ok=True)
J = open("vues/journal.txt", "w")
def dire(*a): print(*a, flush=True); print(*a, file=J, flush=True)
def sh(c, t=60):
    try: return subprocess.run(["adb", "shell", c], capture_output=True, text=True, timeout=t).stdout
    except Exception as e: return "ERR %s" % e
def photo(n):
    for _ in range(3):
        try:
            with open("vues/%s.png" % n, "wb") as f: subprocess.run(["adb", "exec-out", "screencap", "-p"], stdout=f, timeout=60)
            if os.path.getsize("vues/%s.png" % n): return
        except Exception as e: dire("photo", n, e)
        time.sleep(2)
def fen():
    d = sh("dumpsys window windows"); r = []
    for b in d.split("Window #")[1:]:
        if "package=fr.nova.bulle" in b or "fr.nova.bulle" in b.split("\n")[0]:
            m = re.search(r"[ ]frame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", b)
            ty = re.search(r"ty=(\w+)", b); vis = "isVisible=true" in b
            fl = re.search(r"fl=([A-Z_ 0-9a-f]+)", b)
            r.append(dict(ty=ty and ty[1], f=tuple(map(int, m.groups())) if m else None, vis=vis, touch="NOT_TOUCHABLE" not in b))
    return r
def doigt():
    c = [w for w in fen() if w["ty"] == "APPLICATION_OVERLAY" and w["vis"] and w["touch"] and w["f"] and 0 < w["f"][2] - w["f"][0] < 400]
    return c[0]["f"] if c else None
def centre():
    for _ in range(4):
        f = doigt()
        if f: return ((f[0] + f[2]) // 2, (f[1] + f[3]) // 2)
        time.sleep(1)
    dire("     (boule introuvable)")
PLI = (988, 912)
def service(): return "BulleService" in sh("dumpsys activity services fr.nova.bulle") and "(nothing)" not in sh("dumpsys activity services fr.nova.bulle")
def devant():
    m = re.findall(r"(?:topResumedActivity|ResumedActivity)[=:](.*)", sh("dumpsys activity activities")); return m[0].strip() if m else ""
def ok(n, v, d=""): dire("ok  " if v else "RATE", n, d)
def appuyer(txt):
    for _ in range(8):
        sh("uiautomator dump /sdcard/u.xml"); x = sh("cat /sdcard/u.xml")
        m = re.search(r'text="%s"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"' % txt, x, re.I)
        if m:
            a = list(map(int, m.groups())); sh("input tap %d %d" % ((a[0] + a[2]) // 2, (a[1] + a[3]) // 2)); return True
        time.sleep(1.5)
    return False

sh("settings put global hide_error_dialogs 1"); time.sleep(45); sh("am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS")
r = subprocess.run(["adb", "install", "ancien.apk"], capture_output=True, text=True); dire("ancienne :", r.stdout.strip()[-60:])
r = subprocess.run(["adb", "install", "-r", "nova-bulle.apk"], capture_output=True, text=True)
ok("la nouvelle version s'installe par-dessus l'ancienne", "Success" in r.stdout, r.stdout + r.stderr)
sh("logcat -c")
LIEN = "am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d novabulle://ouvrir --es connexion 'a=0123abcd.essai-essai-essai-essai-0000' fr.nova.bulle"
sh(LIEN); time.sleep(4); photo("01-question")
ok("question avant de se connecter", appuyer("Oui")); time.sleep(2); photo("02-reglages")
ok("le micro est demandé tout seul", appuyer("While using the app")); time.sleep(2); photo("02b-notif"); appuyer("Allow"); time.sleep(3); photo("02c-superposition")
dire("écran :", devant()); ok("l'écran de superposition s'ouvre tout seul", "ettings" in devant())
appuyer("Bulle Nova"); time.sleep(3); appuyer("Allow display over other apps")
time.sleep(1); photo("02d-active"); time.sleep(12)
if "ettings" in devant(): dire("retour automatique : NON"); sh("input keyevent BACK"); time.sleep(2); sh("input keyevent BACK"); time.sleep(10)
ok("la boule part toute seule, l'appli s'efface", service() and "bulle" not in devant(), devant())
photo("03-accueil"); dire(fen())
sh("am start -a android.settings.SETTINGS"); time.sleep(5); dire("dans Réglages, boule visible :", bool(doigt())); photo("04-reglages"); sh("input keyevent HOME"); time.sleep(3)
ok("de retour sur l'accueil : la boule revient", bool(centre()))
sh("am start -a android.intent.action.DIAL"); time.sleep(6); photo("05-clair"); ok("par-dessus une autre appli", bool(centre()), devant())
sh("cmd uimode night yes"); time.sleep(4); photo("05b-sombre"); sh("cmd uimode night no"); time.sleep(4); sh("input keyevent HOME"); time.sleep(3)
taille = list(map(int, re.search(r"(\d+)x(\d+)", sh("wm size")).groups())); L, H = taille
c = centre(); dire("doigt", doigt(), "ecran", L, H)
ok("boule rangée au bord", c and (c[0] < L * .2 or c[0] > L * .8), c)
# les touchers autour passent : une touche du clavier du téléphone, sous le dessin de la boule mais hors de sa zone de toucher
sh("am start -a android.intent.action.DIAL"); time.sleep(5)
def touche(t):
    sh("uiautomator dump /sdcard/u.xml"); x = sh("cat /sdcard/u.xml")
    for n in re.findall(r"<node[^>]*>", x):
        if re.search(r'(text|content-desc)="%s[,"]' % t, n) and 'clickable="true"' in n or re.search(r'text="%s"' % t, n):
            return tuple(map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', n).groups()))
def ecrit():
    sh("uiautomator dump /sdcard/u.xml"); m = re.search(r'text="([^"]*)" resource-id="[^"]*digits"', sh("cat /sdcard/u.xml")); return m[1] if m else None
t6 = touche(6); dire("touche 6 :", t6, "boule :", c)
if t6:
    y = (t6[1] + t6[3]) // 2; k = centre()
    sh("input motionevent DOWN %d %d" % k)
    for q in range(1, 7): sh("input motionevent MOVE %d %d" % (k[0] - (30 if q < 6 else 0), k[1] + (y - k[1]) * q // 6))
    sh("input motionevent UP %d %d" % (k[0], y)); time.sleep(2); k = centre(); av = ecrit()
    px = k[0] - int(50 * 2.625); sh("input tap %d %d" % (px, k[1])); time.sleep(1.5); photo("05c-a-cote"); ap = ecrit()
    ok("toucher juste à côté de la boule : reçu par l'appli dessous", ap != av and ap, (av, ap, px, k))
# déplacement
sh("input keyevent HOME"); time.sleep(3); sh("am start -a android.intent.action.DIAL"); time.sleep(4)
c = centre() or PLI
sh("input motionevent DOWN %d %d" % c)
for k in range(1, 9): sh("input motionevent MOVE %d %d" % (c[0] + (int(L * .3) - c[0]) * k // 8, c[1] + (int(H * .6) - c[1]) * k // 8))
photo("06-tenue"); sh("input motionevent UP %d %d" % (int(L * .3), int(H * .6))); time.sleep(2)
n = centre() or PLI; photo("07-rangee"); ok("glissée : se range au bord gauche, à la bonne hauteur", n and n[0] < L * .2 and abs(n[1] - H * .6) < H * .06, n)
# appui, second appui
sh("input tap %d %d" % n); time.sleep(1.2); photo("08-appui"); time.sleep(3); photo("08b-appui"); ok("appui : la boule reste, rien ne s'ouvre", centre() and "bulle" not in devant(), devant())
sh("input tap %d %d" % n); time.sleep(1.5); photo("09-second-appui")
# appui long
sh("input motionevent DOWN %d %d" % n); time.sleep(1.5); photo("10a-long"); sh("input motionevent UP %d %d" % n); time.sleep(4); photo("10-grand"); g = [w["f"] for w in fen() if w["ty"] == "APPLICATION_OVERLAY" and w["f"]]
ok("appui long : Nova en grand", any(f[2] - f[0] > L * .8 and f[3] - f[1] > H * .4 for f in g), g)
sh("input keyevent BACK"); time.sleep(2); photo("11-repliee");  ok("retour : elle redevient boule", bool(centre()), centre())
# rotation
sh("settings put system accelerometer_rotation 0"); sh("settings put system user_rotation 1"); time.sleep(5); photo("12-paysage")
p = centre(); ok("rotation : toujours dans l'écran, au bord", p and 0 < p[1] < L and (p[0] < H * .2 or p[0] > H * .7), p)
sh("settings put system user_rotation 0"); time.sleep(4); ok("retour en portrait", bool(centre()), centre())
# réseau
sh("svc wifi disable"); sh("svc data disable"); time.sleep(6); q = centre() or PLI; sh("input tap %d %d" % q); time.sleep(1.5); photo("13-sans-reseau"); ok("sans réseau : la boule est là", service())
sh("svc wifi enable"); sh("svc data enable"); time.sleep(12); photo("14-reseau-revenu"); ok("réseau revenu : toujours là", service())
# batterie
def cpu():
    pid = sh("pidof fr.nova.bulle").split(); s = sh("cat /proc/%s/stat" % pid[0]).rsplit(")", 1)[1].split(); return int(s[11]) + int(s[12])
def fils(n):
    p = sh("pidof fr.nova.bulle").split()[0]
    def lit(): return {l.split(" (")[0]: (l.split(" (")[1].rsplit(")")[0], sum(map(int, l.rsplit(") ", 1)[1].split()[11:13]))) for l in sh("cat /proc/%s/task/*/stat" % p).splitlines() if " (" in l}
    a = lit(); time.sleep(10); b = lit()
    dire(n, sorted(((round((v[1] - a[k][1]) / 10, 1), v[0]) for k, v in b.items() if k in a), reverse=True)[:8])
def rendu():
    p = sh("ps -A -o PID,%CPU,NAME | grep -i -E 'webview|nova|surfaceflinger'"); dire("processus :\n" + p)
time.sleep(8); fils("fils au repos"); rendu(); a = cpu(); time.sleep(20); b = cpu(); dire("processeur au repos : %.1f %% d'un coeur" % ((b - a) / 20))
sh("input keyevent SLEEP"); time.sleep(4); fils("fils écran éteint"); a = cpu(); time.sleep(20); b = cpu(); dire("processeur écran éteint : %.1f %% d'un coeur" % ((b - a) / 20))
sh("input keyevent WAKEUP"); sh("wm dismiss-keyguard"); time.sleep(3); photo("15-rallume"); ok("écran rallumé : la boule est là", bool(centre()))
# fermeture
c = centre() or PLI; xc, yc = L // 2, None
sh("input motionevent DOWN %d %d" % c); sh("input motionevent MOVE %d %d" % (L // 2, H // 2)); time.sleep(.6); 
d = 420 / 160; dens = int(re.findall(r"(\d+)", sh("wm density"))[-1]) / 160; yc = int(H - 110 * dens)
for k in range(1, 7): sh("input motionevent MOVE %d %d" % (xc, H // 2 + (yc - H // 2) * k // 6))
time.sleep(.6); photo("16-croix"); sh("input motionevent UP %d %d" % (xc, yc)); time.sleep(3); photo("17-fermee")
ok("lâchée sur la croix : tout s'arrête", not service() and not centre(), fen())
sh(LIEN); time.sleep(8); ok("relancée depuis Nova : sans question", bool(centre()) and "bulle" not in devant(), devant()); photo("18-relancee")
log = sh("logcat -d -b crash"); ok("aucun plantage", "fr.nova.bulle" not in log, log[-1500:])
l = sh("logcat -d"); dire("journal appli :", [x[6:200] for x in l.splitlines() if "BulleNova" in x][-20:]); ok("la connexion n'est jamais dans le journal de l'appli", not [x for x in l.splitlines() if "essai-essai" in x and "am start" not in x and "ActivityTaskManager" not in x and "adbd" not in x], [x[:300] for x in l.splitlines() if "essai-essai" in x][:5])
